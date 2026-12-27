"""Pure transforms for unattended imports. Missing observations never become zero."""
import collections
import copy
import datetime as dt
import hashlib
import json
import math
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

UTC = dt.timezone.utc
SE = ZoneInfo('Europe/Stockholm')
FUELS = ['nuclear','hydro','wind','windOffshore','solar','thermal','other','energyStorage','total']
def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()
def fingerprint(value):
    return hashlib.sha256(encoded(value)).hexdigest()
def stamp(value):
    return int(dt.datetime.fromisoformat(value.replace('Z','+00:00')).timestamp())
def iso_now():
    return dt.datetime.now(UTC).isoformat()
def esett_time(day):
    return dt.datetime.combine(day,dt.time(),SE).astimezone(UTC).isoformat(timespec='milliseconds').replace('+00:00','Z')

def merge_umm(snapshot, messages):
    result=copy.deepcopy(snapshot)
    chains={t['id']:t for t in result['threads']}
    parents={};parent_times={}
    for t in chains.values():
        for v in sorted(t['versions'],key=lambda v:v['pub']):
            for u in v['units']:
                if u['sub']!=u['id'] and v['pub']>=parent_times.get(u['sub'],-1):
                    parents[u['sub']]=(u['id'],u['name']);parent_times[u['sub']]=v['pub']
    for m in sorted(messages,key=lambda m:m.get('publicationDate','')):
        for u in m.get('generationUnits',[]):
            if u.get('eic') and u.get('productionUnitEic'):parents[u['eic']]=(u['productionUnitEic'],u.get('productionUnitName',u['name']))
    changed=set();revisions=[]
    for m in messages:
        us=[]
        for u in m.get('productionUnits',[])+m.get('generationUnits',[]):
            mapped=parents.get(u.get('eic')) if not u.get('productionUnitEic') else None
            name=u.get('productionUnitName') or (mapped[1] if mapped else u['name'])
            ident=u.get('productionUnitEic') or (mapped[0] if mapped else u.get('eic')) or name
            us.append({'id':ident,'sub':u.get('eic') or ident,'name':name,'generator':u.get('name') if u.get('productionUnitName') or mapped else None,
                'fuel':u.get('fuelType'),'area':u.get('areaName'),'capacity':u.get('productionUnitInstalledCapacity',u.get('installedCapacity')),
                'generatorCapacity':u.get('installedCapacity'),'periods':[[stamp(p['eventStart']),stamp(p['eventStop']),p.get('unavailableCapacity'),p.get('availableCapacity')] for p in u.get('timePeriods',[]) if p.get('eventStart') and p.get('eventStop')]})
        if not us:continue
        version=m['version'];mid=m['messageId']
        if not isinstance(version,int) or version<1:raise ValueError('invalid_umm_version')
        v={'v':version,'pub':stamp(m['publicationDate']),'status':m.get('eventStatus'),'type':m.get('unavailabilityType'),
           'reason':m.get('unavailabilityReason',''),'remarks':m.get('remarks',''),'cancel':m.get('cancellationReason',''),'units':us}
        t=chains.setdefault(mid,{'id':mid,'publisher':m.get('publisherName',''),'complete':False,'versions':[]})
        old=next((x for x in t['versions'] if x['v']==version),None)
        if old is not None and fingerprint(old)==fingerprint(v):continue
        if old:t['versions'].remove(old)
        t['versions'].append(v);t['versions'].sort(key=lambda x:x['v'])
        t['complete']=[x['v'] for x in t['versions']]==list(range(1,max(x['v'] for x in t['versions'])+1))
        changed.add(mid);revisions.append({'id':mid,'version':version,'hash':fingerprint(v),'correctedSameVersion':old is not None})
    result['threads']=list(chains.values())
    return result,changed,revisions

def merge_esett(snapshot, records, today):
    result=copy.deepcopy(snapshot);days={r['date']:r for r in result['production']}
    if not isinstance(records,list):raise ValueError('invalid_esett_response')
    valid=0
    for r in records:
        day=r.get('timestamp','')[:10]
        if not day or day>=str(today):continue
        if any(not isinstance(r.get(k),(int,float)) or isinstance(r.get(k),bool) or not math.isfinite(r[k]) for k in FUELS):continue
        if r['total']<0:raise ValueError('invalid_esett_total')
        days[day]={'date':day,'utc':r['timestampUTC'],**{k:round(r[k],3) for k in FUELS}};valid+=1
    if not valid:raise ValueError('esett_no_complete_days')
    result['production']=sorted(days.values(),key=lambda r:r['date'])
    return result

def merge_units(previous, recent, first_full_day, last_full_day):
    """Only replace Swedish days fully bracketed by fetched UTC days."""
    out=copy.deepcopy(previous);units={u['id']:u for u in out['units']}
    for fresh in recent['units']:
        old=units.get(fresh['id'])
        if old is None:
            old={**fresh,'days':[]};units[old['id']]=old
        rows={r[0]:r for r in old['days']}
        fresh_rows={r[0]:r for r in fresh['days']}
        for s,r in list(rows.items()):
            day=dt.datetime.fromtimestamp(s,SE).date()
            if first_full_day<=day<=last_full_day and s not in fresh_rows:
                raise ValueError('entsoe_lost_existing_day')
        for s,r in fresh_rows.items():
            day=dt.datetime.fromtimestamp(s,SE).date()
            if not first_full_day<=day<=last_full_day:continue
            before=rows.get(s)
            if before and (r[2]+.0001<before[2] or r[3]<before[3]):raise ValueError('entsoe_coverage_regression')
            rows[s]=r
        old['days']=sorted(rows.values());old['generators'].update(fresh['generators'])
        old['expectedGenerators']=max(old['expectedGenerators'],fresh['expectedGenerators'])
    # A formerly reporting plant must not silently disappear from the refreshed window.
    seen={u['id'] for u in recent['units']}
    for u in previous['units']:
        if u['id'] not in seen and any(first_full_day<=dt.datetime.fromtimestamp(r[0],SE).date()<=last_full_day for r in u['days']):raise ValueError('entsoe_missing_existing_plant')
    out['units']=sorted(units.values(),key=lambda u:u['name'])
    for field in ('productionUnitAliases','identityEvidence'):
        if field in recent['meta']:out['meta'][field]=copy.deepcopy(recent['meta'][field])
    stamps=[r[0] for u in out['units'] for r in u['days']]
    out['meta'].update({'generatedAt':iso_now(),'firstDate':dt.datetime.fromtimestamp(min(stamps),SE).date().isoformat(),'lastDate':dt.datetime.fromtimestamp(max(stamps),SE).date().isoformat(),'plantCount':len(units),'generatorCount':sum(len(u['generators']) for u in units.values()),'lastIncrementalImport':recent['meta'],'requestDaysScope':'initial-seed-import','requestedToUTC':max(previous['meta'].get('requestedToUTC',''),recent['meta'].get('requestedToUTC','')),'unmatchedGenerators':sorted(set(previous['meta'].get('unmatchedGenerators',[]))|set(recent['meta'].get('unmatchedGenerators',[])))})
    return out

def update_meta(snapshot):
    m=snapshot['meta'];ts=snapshot['threads'];ps=snapshot['production']
    m.update({'generatedAt':iso_now(),'firstPublication':min(v['pub'] for t in ts for v in t['versions']),
        'lastPublication':max(v['pub'] for t in ts for v in t['versions']),'threadCount':len(ts),
        'versionCount':sum(len(t['versions']) for t in ts),'incompleteChains':sum(not t['complete'] for t in ts),
        'productionFirst':ps[0]['date'],'productionLast':ps[-1]['date'],'productionDays':len(ps)})

@lru_cache(maxsize=1)
def reviewed_invalid_umm_versions():
    # Exact, manually reviewed source payloads only. Invalid periods remain
    # invalid and are excluded by the existing analytical time filters.
    review=json.loads((Path(__file__).resolve().parents[1]/'data/umm-reviewed-anomalies.json').read_text())
    if review.get('format')!=1:raise ValueError('invalid_umm_review_format')
    return {(issue['messageId'],version['version']):set(version['contentHashes']) for issue in review['issues'] for version in issue['versions']}

def validate(snapshot, previous=None):
    if not snapshot.get('threads') or not snapshot.get('production') or not snapshot.get('reactors') or not snapshot.get('unitProduction',{}).get('units'):raise ValueError('empty_dataset')
    ids=[t['id'] for t in snapshot['threads']]
    if len(ids)!=len(set(ids)):raise ValueError('duplicate_chains')
    old_versions={(t['id'],v['v']):fingerprint(v) for t in previous['threads'] for v in t['versions']} if previous else {}
    for t in snapshot['threads']:
        vs=[v['v'] for v in t['versions']]
        if vs!=sorted(set(vs)) or not vs:raise ValueError('invalid_chain')
        if t['complete']!=(vs==list(range(1,max(vs)+1))):raise ValueError('wrong_completeness')
        for v in t['versions']:
            for u in v['units']:
                for p in u['periods']:
                    if not all(isinstance(s,(int,float)) and math.isfinite(s) for s in p[:2]):raise ValueError('invalid_umm_period')
                    if p[1]<=p[0]:
                        key=(t['id'],v['v']);digest=fingerprint(v)
                        if old_versions.get(key)!=digest and digest not in reviewed_invalid_umm_versions().get(key,set()):raise ValueError('invalid_umm_period')
    if previous:
        old={t['id']:{v['v'] for v in t['versions']} for t in previous['threads']}
        current={t['id']:{v['v'] for v in t['versions']} for t in snapshot['threads']}
        if any(not vs.issubset(current.get(k,set())) for k,vs in old.items()):raise ValueError('history_regression')
        if not {p['date'] for p in previous['production']}.issubset({p['date'] for p in snapshot['production']}):raise ValueError('production_history_regression')
    encoded(snapshot) # rejects NaN/Infinity before a release is uploaded

def chain_index(chains):
    return [{'id':t['id'],'publisher':t['publisher'],'version':t['versions'][-1]['v'],'publishedAt':t['versions'][-1]['pub'],'complete':t['complete'],'hash':fingerprint(t)} for t in chains]
