"""Resumable monthly hourly history; bulk archives share the existing KV budget."""
import argparse, concurrent.futures, datetime as dt, gzip, hashlib, json, os, threading, time, urllib.parse
from pathlib import Path
from collect import Backend, ROOT, SafeError, http
from collector import UTC, encoded, iso_now
from history_data import parse, hourly, area_rows

CONFIG=json.loads((ROOT/'data/history-config.json').read_text())
lock=threading.Lock();next_request=[0.0]

def fetch(params, start, end, token):
    query={**params,'periodStart':dt.datetime.fromtimestamp(start,UTC).strftime('%Y%m%d%H%M'),'periodEnd':dt.datetime.fromtimestamp(end,UTC).strftime('%Y%m%d%H%M'),'securityToken':token}
    cache=ROOT/'.cache/history'/str(hashlib.sha256(encoded({**params,'start':start,'end':end})).hexdigest()+'.xml');cache.parent.mkdir(parents=True,exist_ok=True)
    if cache.exists() and time.time()-cache.stat().st_mtime<21600:payload=cache.read_bytes()
    else:
        with lock:
            delay=max(0,next_request[0]-time.monotonic());next_request[0]=max(time.monotonic(),next_request[0])+.3
        time.sleep(delay)
        payload=http('https://web-api.tp.entsoe.eu/api?'+urllib.parse.urlencode(query),limit=25000000)
        if token.encode() not in payload:cache.write_bytes(payload)
    if token.encode() in payload:raise SafeError('credential_in_source')
    return payload

def archive_sources(backend,raw,values,checks,previous_meta=None):
    hashes={name:hashlib.sha256(encoded({'status':checks[name],'series':series})).hexdigest() for name,series in values.items()}
    if previous_meta and previous_meta.get('sourceHashes')==hashes and previous_meta.get('rawKeys'):
        return previous_meta['rawKeys'],hashes,True
    raw_keys=[];pack={};pack_bytes=0
    for name,source in sorted(raw.items()):
        pack[name]=source;source_bytes=len(encoded({name:source}));pack_bytes+=source_bytes
        if pack_bytes>25000000:
            last=pack.pop(name)
            if pack:raw_keys.append(backend.archive(pack,'raw'))
            pack={name:last};pack_bytes=source_bytes
    if pack:raw_keys.append(backend.archive(pack,'raw'))
    return raw_keys,hashes,False


def collect_month(month, backend, token, previous=None,previous_meta=None):
    now=time.time()
    y,m=map(int,month.split('-'));start=int(dt.datetime(y,m,1,tzinfo=UTC).timestamp());end=int(dt.datetime(y+(m==12),m%12+1,1,tzinfo=UTC).timestamp());end=min(end,int(now//3600)*3600)
    if end<=start:raise SafeError('history_month_not_ready' if start<=now else 'future_month')
    raw={};checks={};values={};tasks=[]
    for area,c in CONFIG['areas'].items():
        for kind,args in [('generation',{'documentType':'A75','processType':'A16','in_Domain':c['id']}),('load',{'documentType':'A65','processType':'A16','outBiddingZone_Domain':c['id']}),('price',{'documentType':'A44','in_Domain':c['id'],'out_Domain':c['id'],'contract_MarketAgreement.type':'A01'})]:
            if kind=='price' and area=='all':continue
            tasks.append((area+':'+kind,kind,args,start,end,area))
    for a,b in CONFIG['connections']:
        for left,right in [(a,b),(b,a)]:tasks.append((left+'>'+right,'flow',{'documentType':'A11','out_Domain':CONFIG['areas'][left]['id'],'in_Domain':CONFIG['areas'][right]['id']},start,end,''))
    a=start
    while a<end:
        tasks.append(('unit:'+str(a),'generation',{'documentType':'A73','processType':'A16','in_Domain':CONFIG['areas']['all']['id']},a,min(a+86400,end),''));a+=86400
    # Annual reference capacities; retain them with the exact imported month's sources.
    for area in ['all','SE1','SE2','SE3','SE4','FI','DK1','DK2']:
        tasks.append((area+':capacity','capacity',{'documentType':'A68','processType':'A33','in_Domain':CONFIG['areas'][area]['id']},int(dt.datetime(y,1,1,tzinfo=UTC).timestamp()),int(dt.datetime(y+1,1,1,tzinfo=UTC).timestamp()),area))
    def work(task):
        name,kind,args,a,b,area=task
        try:
            payload=fetch(args,a,b,token);raw[name]=payload.decode();parsed=parse(payload,kind,area);return name,parsed,'ok' if parsed else 'no_data'
        except Exception:
            # Never log upstream exception text or an authenticated URL.
            return name,[],'unavailable'
    # More waiting requests may overlap, but the shared 0.3-second start gate
    # still caps the upstream request rate. Slow sources do not hold up logging.
    with concurrent.futures.ThreadPoolExecutor(max_workers=32) as pool:
        futures=[pool.submit(work,t) for t in tasks]
        for i,future in enumerate(concurrent.futures.as_completed(futures),1):
            name,parsed,state=future.result()
            values[name]=parsed;checks[name]=state
            if i%30==0:print(month,'sources',i,'/',len(tasks),flush=True)
    failed=[t for t in tasks if checks.get(t[0])=='unavailable']
    if failed:
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            for name,parsed,state in pool.map(work,failed):values[name]=parsed;checks[name]=state
    areas={}
    for area in CONFIG['areas']:
        checked={}
        for field,kind in [('generation','generation'),('load','load'),('price','price')]:
            try:
                series=values.get(area+':'+field,[])
                if field=='generation':
                    for fuel in {s['fuel'] for s in series}:hourly([s for s in series if s['fuel']==fuel],start,end)
                else:hourly(series,start,end)
                checked[field]=series
            except ValueError:
                checked[field]=[];checks[area+':'+field]='conflicting_values';print('Conflicting source series:',area,field,flush=True)
        areas[area]=area_rows(checked['generation'],checked['load'],checked['price'],start,end)
        areas[area]['capacity']={s['fuel']:s['mw'] for s in values.get(area+':capacity',[])}
    if not areas['all']['capacity']:
        for fuel in set().union(*(areas[a]['capacity'] for a in ['SE1','SE2','SE3','SE4'])):
            relevant=[a for a in ['SE1','SE2','SE3','SE4'] if any(fuel in r['fuel'] for r in values.get(a+':generation',[]))]
            if relevant and all(areas[a]['capacity'].get(fuel,0)>0 for a in relevant):areas['all']['capacity'][fuel]=sum(areas[a]['capacity'].get(fuel,0) for a in relevant)
    # Keep every exact published generator -> plant link from the existing import.
    seed=json.loads((ROOT/'data/unit-production.json').read_text());units={};plants=seed['units']
    all_series=[s for k,vs in values.items() if k.startswith('unit:') for s in vs]
    for u in plants:
        maps=[hourly([s for s in all_series if s['id']==gid],start,end) for gid in u['generators']]
        rows=[[t,round(sum(m[t] for m in maps),5)] for t in range(start,end,3600) if maps and all(t in m for m in maps)]
        units[u['id']]={'name':u['name'],'rows':rows}
    flows={}
    for a,b in CONFIG['connections']:
        forward=hourly(values.get(a+'>'+b,[]),start,end);reverse=hourly(values.get(b+'>'+a,[]),start,end)
        flows[a+'|'+b]=[[t,round(v-reverse[t],5)] for t,v in forward.items() if t in reverse]
    result={'format':1,'month':month,'from':start,'to':end,'areas':areas,'units':units,'flows':flows,'checks':checks,'capacityBasis':'A68 annual January-1 reference, not exact intra-year fleet','priceSelection':'A01, classification sequence blank or 1; DELU strictly 1; other auctions retained only in raw sources'}
    # A source outage must never erase previously available hourly values.
    if previous:
        for area,new in result['areas'].items():
            old=previous.get('areas',{}).get(area)
            if not old:continue
            fuels=sorted(set(old['fuels'])|set(new['fuels']));old_map={r[0]:r for r in old['rows']};rows=[]
            for row in new['rows']:
                past=old_map.get(row[0]);joined=row[:3]
                for col in (1,2):
                    if joined[col] is None and past:joined[col]=past[col]
                joined += [row[3+new['fuels'].index(f)] if f in new['fuels'] and row[3+new['fuels'].index(f)] is not None else past[3+old['fuels'].index(f)] if past and f in old['fuels'] else None for f in fuels]
                rows.append(joined)
            new.update(fuels=fuels,rows=rows,capacity=new['capacity'] or old.get('capacity',{}))
        for ident,u in result['units'].items():
            old=previous.get('units',{}).get(ident,{});u['rows']=sorted({**dict(old.get('rows',[])),**dict(u['rows'])}.items())
        for pair,rows in result['flows'].items():result['flows'][pair]=sorted({**dict(previous.get('flows',{}).get(pair,[])),**dict(rows)}.items())
    if not any(r[1] is not None for r in areas['all']['rows']):raise SafeError('national_load_missing')
    # Pack source responses together. No KV object per hour, day or generator.
    raw_keys,source_hashes,reused=archive_sources(backend,raw,values,checks,previous_meta)
    key=backend.archive(result,'history');stamp=iso_now()
    backend.post('/v1/history',{'month':month,'key':key,'fetchedAt':stamp,'meta':{'rawKeys':raw_keys,'sourceHashes':source_hashes,'rawReused':reused,'from':start,'to':end,'areas':list(areas),'sourcesOK':sum(v=='ok' for v in checks.values()),'sourcesTotal':len(checks)}})
    print(json.dumps({'month':month,'status':'published','sourcesOK':sum(v=='ok' for v in checks.values()),'sourcesTotal':len(checks)}),flush=True)

def main():
    p=argparse.ArgumentParser();p.add_argument('--months');p.add_argument('--max-months',type=int,default=1);p.add_argument('--refresh',action='store_true');args=p.parse_args();os.environ.setdefault('DRIFT_WORK_CLASS','history');backend=Backend();token=os.environ['ENTSOE_TOKEN'].strip();index=backend.get('/v1/history-index');known={m['month']:m for m in index['months']};delayed={m['month'] for m in index.get('failures',[]) if dt.datetime.fromisoformat(m['retryAfter'])>dt.datetime.now(UTC)}
    now=dt.datetime.now(UTC);months=[f'{y}-{m:02}' for y in range(2020,now.year+1) for m in range(1,13) if (y,m)<=(now.year,now.month)]
    if args.months:
        left,right=args.months.split(':') if ':' in args.months else (args.months,args.months);months=[m for m in months if left<=m<=right]
    months=sorted(months,reverse=True)
    if not args.refresh:
        recent=now.strftime('%Y-%m')
        months=[m for m in months if m not in known or m==recent and (now-dt.datetime.fromisoformat(known[m]['fetchedAt'])).total_seconds()>43200]
    else:months=sorted(months,key=lambda m:known.get(m,{}).get('fetchedAt',''))
    months=[m for m in months if m not in delayed]
    count=0;failures=[]
    for month in months:
        if count>=args.max_months:break
        quota=backend.get('/v1/budget?class='+os.environ['DRIFT_WORK_CLASS'])
        if quota['available']<8:print('History paused; writes reserved for live and daily production.',flush=True);raise SystemExit(75)
        previous=None;previous_meta=None
        if month in known:
            previous=json.loads(gzip.decompress(backend.request('/v1/history?month='+month)))
            previous_meta=backend.get('/v1/history-meta?month='+month)
        try:collect_month(month,backend,token,previous,previous_meta)
        except (SafeError,ValueError) as e:
            if str(e)=='history_month_not_ready':
                print(json.dumps({'month':month,'status':'deferred','reason':'no_complete_hour_yet'}),flush=True);raise SystemExit(1 if failures else 75)
            if str(e)=='budget_deferred':print('History paused by server priority budget; uploaded parts remain reusable.',flush=True);raise SystemExit(75)
            failures.append(month);backend.post('/v1/history-failure',{'month':month});print(json.dumps({'month':month,'status':'failed','error':'history_month_unavailable'}),flush=True)
        count+=1
    if failures:raise SystemExit(1)

if __name__=='__main__':main()
