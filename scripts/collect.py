#!/usr/bin/env python3
"""Cloud runner: fetch, archive, validate, then atomically publish a data release.

Only environment variables carry machine credentials. Source URLs and upstream
exceptions are deliberately never logged. No runtime data is committed to Git.
"""
import argparse
import concurrent.futures
import copy
import datetime as dt
import gzip
from http.client import HTTPException
import threading
import traceback
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from collector import UTC,SE,encoded,fingerprint,iso_now,esett_time,merge_umm,merge_esett,merge_units,update_meta,validate,chain_index
import import_entsoe as entsoe

ROOT=Path(__file__).resolve().parents[1]
AREAS=['10Y1001A1001A44P','10Y1001A1001A45N','10Y1001A1001A46L','10Y1001A1001A47J']
class SafeError(Exception):pass
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

def http(url,*,data=None,method=None,headers=None,limit=25000000):
    for attempt in range(3):
        try:
            req=urllib.request.Request(url,data=data,method=method,headers={'User-Agent':'Driftkollen/1.0',**(headers or {})})
            with urllib.request.build_opener(NoRedirect).open(req,timeout=55) as r:
                result=r.read(limit+1)
                if len(result)>limit:raise SafeError('response_too_large')
                return result
        except urllib.error.HTTPError as e:
            if e.code in (429,507):
                try:reason=json.loads(e.read(2048)).get('error')
                except (ValueError,OSError):reason=None
                if reason in ('priority_budget_reserved','daily_write_budget_reached','archive_budget_reached'):raise SafeError('budget_deferred') from None
            if e.code in (429,500,502,503,504,599) and attempt<2:time.sleep(2**(attempt+1));continue
            raise SafeError('http_'+str(e.code)) from None
        except (urllib.error.URLError,TimeoutError,HTTPException,OSError):
            if attempt==2:raise SafeError('network_unavailable') from None
            time.sleep(2**attempt)
    raise SafeError('request_failed')

class Backend:
    def __init__(self):
        self.base=os.environ['DRIFT_DATA_URL'].rstrip('/');self.token=os.environ['DRIFT_WRITE_TOKEN'];self.raw_keys=[];self.source_hashes={};self.known_keys=set()
        if not self.base.startswith('https://') or not self.token:raise SafeError('backend_not_configured')
    def request(self,path,data=None,method=None,headers=None):
        h={'Authorization':'Bearer '+self.token,'X-Drift-Work-Class':os.environ.get('DRIFT_WORK_CLASS','maintenance'),**(headers or {})}
        if data is not None and not isinstance(data,bytes):data=encoded(data);h['Content-Type']='application/json'
        return http(self.base+path,data=data,method=method,headers=h)
    def get(self,path):return json.loads(self.request(path))
    def post(self,path,data):return json.loads(self.request(path,data))
    def archive(self,value,prefix='raw',suffix='json.gz'):
        raw=value if isinstance(value,bytes) else encoded(value)
        compressed=bytearray(gzip.compress(raw,compresslevel=9,mtime=0));compressed[9]=3;compressed=bytes(compressed);digest=hashlib.sha256(compressed).hexdigest();key=f'{prefix}/{digest}.{suffix}'
        if len(compressed)>8000000:raise SafeError('upload_too_large')
        if key not in self.known_keys:
            self.request('/v1/blob?'+urllib.parse.urlencode({'key':key}),compressed,method='PUT',headers={'Content-Length':str(len(compressed)),'X-Content-SHA256':digest})
            self.known_keys.add(key)
        if prefix=='raw':self.raw_keys.append(key)
        return key
    def snapshot(self,manifest=None):
        path='/v1/blob?'+urllib.parse.urlencode({'key':manifest['snapshotKey']}) if manifest else '/v1/snapshot'
        return json.loads(gzip.decompress(self.request(path)))
    def prime(self,manifest):
        # Published immutable parts need no repeated PUT/SQL lookup. This avoids
        # hundreds of round trips on every UMM update, preserving Actions minutes.
        key=manifest['partsKey'];parts=json.loads(gzip.decompress(self.request('/v1/blob?'+urllib.parse.urlencode({'key':key}))))
        self.known_keys.update([key,manifest['snapshotKey'],*manifest.get('rawKeys',[])])
        for field in ('threads','production','units'):self.known_keys.update(parts[field])
        self.known_keys.update(parts[field] for field in ('meta','unitMeta','reactors'))
    def indexes(self,threads):
        rows=chain_index(threads);batches=[rows[i:i+20] for i in range(0,len(rows),20)]
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(lambda batch:self.post('/v1/index',{'chains':batch}),batches))
    def revisions(self,rows):
        batches=[rows[i:i+20] for i in range(0,len(rows),20)]
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(lambda batch:self.post('/v1/revisions',{'revisions':batch}),batches))
    def archive_parts(self,snapshot):
        groups={}
        for t in snapshot['threads']:groups.setdefault(hashlib.sha256(t['id'].encode()).hexdigest()[:2],[]).append(t)
        years={}
        for p in snapshot['production']:years.setdefault(p['date'][:4],[]).append(p)
        chunks=[sorted(g,key=lambda t:t['id']) for _,g in sorted(groups.items())]
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:thread_keys=list(pool.map(lambda g:self.archive(g,'seed'),chunks))
        parts={'format':1,'threads':thread_keys,'threadOrder':[t['id'] for t in snapshot['threads']],
               'production':[self.archive(g,'seed') for _,g in sorted(years.items())],
               'units':[self.archive(u,'seed') for u in snapshot['unitProduction']['units']],
               'meta':self.archive(snapshot['meta'],'seed'),'unitMeta':self.archive(snapshot['unitProduction']['meta'],'seed'),
               'reactors':self.archive(snapshot['reactors'],'seed')}
        return self.archive(parts,'seed')
    def restore(self,release):
        def get(key):return json.loads(gzip.decompress(self.request('/v1/blob?'+urllib.parse.urlencode({'key':key}))))
        parts=get(release['partsKey']);threads={t['id']:t for key in parts['threads'] for t in get(key)}
        return {'meta':get(parts['meta']),'threads':[threads[k] for k in parts['threadOrder']],
                'production':[p for key in parts['production'] for p in get(key)],'reactors':get(parts['reactors']),
                'unitProduction':{'meta':get(parts['unitMeta']),'units':[get(k) for k in parts['units']]}}

def upstream(base,args,*,token=None):
    allowed=['https://ummapi.nordpoolgroup.com/messages','https://api.opendata.esett.com/EXP16/Aggregate','https://web-api.tp.entsoe.eu/api']
    if base not in allowed:raise SafeError('unsupported_source')
    payload=http(base+'?'+urllib.parse.urlencode(args,doseq=True),limit=10000000)
    if token and token.encode() in payload:raise SafeError('credential_in_source_response')
    return payload

def collect_umm(backend,snapshot,*,audit=False):
    start=dt.datetime.fromtimestamp(snapshot['meta']['firstPublication'] if audit else snapshot['meta']['lastPublication']-2*86400,UTC).isoformat()
    records={};stop=None;max_pages=60 if audit else 12
    for page in range(max_pages):
        args={'areas':AREAS,'messageTypes':'1','includeOutdated':'true','limit':'1000','publicationStartDate':start}
        if stop:args['publicationStopDate']=stop
        payload=upstream('https://ummapi.nordpoolgroup.com/messages',args);data=json.loads(payload)
        if not isinstance(data.get('items'),list):raise SafeError('umm_invalid_response')
        backend.archive(payload)
        before=len(records)
        for m in data['items']:records[m['messageId'],m['version']]=m
        if len(data['items'])<1000:break
        next_stop=data['items'][-1]['publicationDate']
        if len(records)==before or next_stop==stop:raise SafeError('umm_pagination_incomplete')
        stop=next_stop
    else:raise SafeError('umm_page_budget_reached')
    if not records:raise SafeError('umm_empty_response')
    return merge_umm(snapshot,list(records.values()))

def fetch_entsoe_days(days,fetch_day):
    """Keep successful days and recover only transient failures after a quiet pause.

    No incomplete dataset is published: the caller builds/merges only after this
    iterator finishes. URLs, credentials and response bodies never enter logs.
    """
    transient={'network_unavailable','http_429','http_500','http_502','http_503','http_504','http_599'}
    failed=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futures={pool.submit(fetch_day,day):day for day in days}
        try:
            for future in concurrent.futures.as_completed(futures):
                day=futures[future]
                try:result=future.result()
                except SafeError as error:
                    if str(error) not in transient:raise
                    failed.append(day)
                    print(json.dumps({'A73Day':day.isoformat(),'status':'retry_pending','reason':str(error)}),flush=True)
                else:yield result
        finally:
            for future in futures:future.cancel()
    if failed:
        print(json.dumps({'A73RecoveryDays':len(failed),'pauseSeconds':15,'concurrency':1}),flush=True)
        time.sleep(15)
        for day in sorted(failed):
            try:result=fetch_day(day)
            except SafeError as error:
                if str(error) in transient:
                    print(json.dumps({'A73Day':day.isoformat(),'status':'failed','reason':str(error)}),flush=True)
                raise
            else:yield result

def collect_production(backend,snapshot,*,audit=False,month=None):
    today=dt.datetime.now(SE).date();start=today-dt.timedelta(days=33)
    # Weekly runs additionally revisit one older month, rotated across the archive.
    windows=[(start,today)]
    if month:
        y,m=map(int,month.split('-'));left=dt.date(y,m,1)
        windows=[(left,dt.date(y+(m==12),m%12+1,1))]
    if audit:
        months=(today.year-2015)*12+today.month-1;offset=(today.isocalendar().week+today.year*52)%max(months,1)
        month=dt.date(2015+offset//12,offset%12+1,1);next_month=dt.date(month.year+(month.month==12),month.month%12+1,1)
        windows.append((month,next_month))
    esett=[]
    for left,right in windows:
        if right<=dt.date(2022,1,1):continue
        args={'mba':AREAS,'resolution':'day','start':esett_time(max(left,dt.date(2022,1,1))),'end':esett_time(right)}
        payload=upstream('https://api.opendata.esett.com/EXP16/Aggregate',args);backend.archive(payload);esett+=json.loads(payload)
    result=merge_esett(snapshot,esett,today) if any(right>dt.date(2022,1,1) for _,right in windows) else copy.deepcopy(snapshot)
    token=os.environ.get('ENTSOE_TOKEN','').strip()
    if not token:raise SafeError('entsoe_token_missing')
    for left,right in windows:
        begin=left-dt.timedelta(days=1);end=min(right,today-dt.timedelta(days=1))
        days=[begin+dt.timedelta(days=i) for i in range((end-begin).days+1)]
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);(root/'data').mkdir();cache=root/'.cache/entsoe';cache.mkdir(parents=True)
            (root/'data/snapshot.json').write_bytes(encoded(result))
            old_root,old_cache=entsoe.ROOT,entsoe.CACHE;entsoe.ROOT,entsoe.CACHE=root,cache
            try:
                request_lock=threading.Lock();next_request=[0.0]
                def fetch_day(day):
                    with request_lock:
                        wait=max(0.0,next_request[0]-time.monotonic());next_request[0]=max(time.monotonic(),next_request[0])+.5
                    time.sleep(wait)
                    a=dt.datetime.combine(day,dt.time(),UTC);b=a+dt.timedelta(days=1)
                    args={'documentType':'A73','processType':'A16','in_Domain':'10YSE-1--------K','periodStart':a.strftime('%Y%m%d%H%M'),'periodEnd':b.strftime('%Y%m%d%H%M'),'securityToken':token}
                    payload=upstream('https://web-api.tp.entsoe.eu/api',args,token=token);parsed=entsoe.normalize(payload,a.timestamp(),b.timestamp())
                    if parsed['status'] not in ('data','no_data'):raise SafeError('entsoe_rejected')
                    return day,payload,parsed
                for i,(day,payload,parsed) in enumerate(fetch_entsoe_days(days,fetch_day),1):
                    semantic=fingerprint(parsed)
                    if backend.source_hashes.get(str(day))!=semantic:backend.archive(payload,suffix='xml.gz')
                    backend.source_hashes[str(day)]=semantic;(cache/(str(day)+'.json')).write_bytes(encoded(parsed))
                    if i%10==0 or i==len(days):print('A73 UTC days checked:',i,'/',len(days),flush=True)
                entsoe.build_dataset(days)
                recent=json.loads((root/'data/unit-production.json').read_bytes())
                result['unitProduction']=merge_units(result['unitProduction'],recent,begin+dt.timedelta(days=1),end)
            finally:entsoe.ROOT,entsoe.CACHE=old_root,old_cache
    return result

def publish(backend,snapshot,previous,manifest,changed,kind):
    print('Validating merged history',flush=True);validate(snapshot,previous);update_meta(snapshot)
    print('Archiving immutable parts',flush=True)
    parts_key=backend.archive_parts(snapshot)
    snapshot_key=backend.archive(snapshot,'snapshots');ident=fingerprint({'snapshotKey':snapshot_key})
    # Raw responses remain archived even when validation prevents publication.
    raw_keys=list(dict.fromkeys(backend.raw_keys))
    if len(raw_keys)>40:
        bundle=backend.archive({'rawKeys':raw_keys},'seed');raw_keys=[bundle]
    release={'id':ident,'snapshotKey':snapshot_key,'previousId':manifest['id'] if manifest else '',
        'createdAt':iso_now(),'partsKey':parts_key,'rawKeys':raw_keys,'kind':kind,
        'sourceHashes':dict(sorted(backend.source_hashes.items())[-200:]),
        'sourceCommit':os.environ.get('GITHUB_SHA') or subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
        'counts':{'threads':len(snapshot['threads']),'versions':snapshot['meta']['versionCount'],'productionDays':len(snapshot['production']),'plants':len(snapshot['unitProduction']['units'])}}
    print('Committing validated release and checking readback',flush=True);backend.post('/v1/commit',release)
    # Read back the exact committed object before declaring success.
    for attempt in range(18):
        try:
            readback=backend.snapshot()
            if fingerprint(readback)==fingerprint(snapshot):break
        except SafeError:pass
        time.sleep(5)
    else:raise SafeError('published_readback_mismatch')
    backend.indexes(changed)
    backend.post('/v1/prune',{})
    return release

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('kind',choices=['bootstrap','umm','production','audit','verify-backup','umm-audit','production-history']);parser.add_argument('--month');args=parser.parse_args()
    os.environ.setdefault('DRIFT_WORK_CLASS',{'umm':'umm','production':'production'}.get(args.kind,'maintenance'))
    if args.kind=='production-history' and (not args.month or not __import__('re').fullmatch(r'20\d\d-(0[1-9]|1[0-2])',args.month)):raise SystemExit('A valid --month is required')
    if args.kind=='verify-backup':
        backend=Backend();release=backend.get('/v1/manifest');restored=backend.restore(release)
        if fingerprint(restored)!=fingerprint(backend.snapshot()):raise SystemExit('Backup reconstruction mismatch')
        print('Independent reconstruction from immutable archive parts matches the published snapshot.');return
    backend=Backend();started=iso_now();runid=os.environ.get('GITHUB_RUN_ID',uuid.uuid4().hex)+'-'+os.environ.get('GITHUB_RUN_ATTEMPT','1')+'-'+args.kind
    run={'id':runid,'kind':args.kind,'startedAt':started,'status':'running'}
    try:
        backend.post('/v1/run',run)
        revisions=[]
        if args.kind=='bootstrap':
            try:backend.get('/v1/manifest')
            except SafeError as e:
                if str(e)!='http_404':raise
            else:raise SafeError('already_initialized')
            snapshot=json.loads((ROOT/'data/snapshot.json').read_bytes());snapshot['unitProduction']=json.loads((ROOT/'data/unit-production.json').read_bytes())
            previous=copy.deepcopy(snapshot);manifest=None;changed=snapshot['threads']
            for p in [ROOT/'data/messages.json',ROOT/'data/production.json']:
                if p.exists():backend.archive(p.read_bytes())
            # The old A73 cache is normalized source-derived data, not original XML.
            legacy={p.stem:json.loads(p.read_bytes()) for p in (ROOT/'.cache/entsoe').glob('*.json')}
            if legacy:backend.archive({'kind':'legacy-normalized-A73-cache','days':legacy},'seed')
        else:
            manifest=backend.get('/v1/manifest');backend.source_hashes=manifest.get('sourceHashes',{});previous=backend.snapshot(manifest);backend.prime(manifest);snapshot=copy.deepcopy(previous)
            changed=set()
            if args.kind in ('umm','audit','umm-audit'):snapshot,changed,revisions=collect_umm(backend,snapshot,audit=args.kind in ('audit','umm-audit'))
            if args.kind in ('production','audit','production-history'):snapshot=collect_production(backend,snapshot,audit=args.kind=='audit',month=args.month)
            # Unchanged UMM checks do not create another full snapshot.
            if args.kind in ('umm','umm-audit') and not changed:
                backend.post('/v1/checks',{'runId':runid,'checks':[{'source':'umm','checkedAt':iso_now(),'coverageEnd':dt.datetime.fromtimestamp(snapshot['meta']['lastPublication'],UTC).isoformat(),'status':'ok'}]})
                backend.post('/v1/run',{**run,'status':'succeeded','finishedAt':iso_now(),'summary':{'unchanged':True}});print('UMM checked; no new or corrected versions.');return
            changed=[t for t in snapshot['threads'] if t['id'] in changed]
        release=publish(backend,snapshot,previous,manifest,changed,args.kind)
        if revisions:
            raw_bundle=backend.archive({'rawKeys':list(dict.fromkeys(backend.raw_keys))},'seed')
            backend.revisions([{**r,'rawKey':raw_bundle,'retrievedAt':iso_now()} for r in revisions])
        sources=[] if args.kind=='production-history' else ['umm','esett','entsoe'] if args.kind in ('bootstrap','audit') else ['umm'] if args.kind in ('umm','umm-audit') else ['esett','entsoe']
        backend.post('/v1/checks',{'runId':runid,'checks':[{'source':s,'checkedAt':iso_now(),'status':'seed' if args.kind=='bootstrap' else 'ok','coverageEnd':dt.datetime.fromtimestamp(snapshot['meta']['lastPublication'],UTC).isoformat() if s=='umm' else snapshot['meta']['productionLast'] if s=='esett' else snapshot['unitProduction']['meta']['lastDate']} for s in sources]})
        backend.post('/v1/run',{**run,'status':'succeeded','finishedAt':iso_now(),'summary':{'release':release['id'],'counts':release['counts']}})
        print(json.dumps({'status':'succeeded','kind':args.kind,'release':release['id'],'counts':release['counts']}))
    except Exception as e:
        safe=str(e) if isinstance(e,(SafeError,ValueError)) and str(e).replace('_','').isalnum() else 'collection_failed'
        try:
            sources=[] if args.kind=='production-history' else ['umm'] if args.kind in ('umm','umm-audit') else ['esett','entsoe'] if args.kind=='production' else ['umm','esett','entsoe']
            status='deferred' if safe=='budget_deferred' else 'failed'
            backend.post('/v1/checks',{'runId':runid,'checks':[{'source':s,'checkedAt':iso_now(),'status':status,'error':safe if safe.replace('_','').isalpha() else 'collection_failed'} for s in sources]})
            backend.post('/v1/run',{**run,'status':status,'finishedAt':iso_now(),'summary':{'error':safe}})
        except Exception:pass
        print('Collection failed: '+safe+' ['+type(e).__name__+']',file=sys.stderr)
        print('Safe diagnostic frames:',json.dumps([{'file':Path(f.filename).name,'function':f.name,'line':f.lineno} for f in traceback.extract_tb(e.__traceback__)]),file=sys.stderr);raise SystemExit(75 if safe=='budget_deferred' else 1) from None

if __name__=='__main__':main()
