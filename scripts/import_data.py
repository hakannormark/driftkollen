"""Reproducible import of public UMM messages and eSett measured production.
Raw payloads are retained locally. Idempotent; rerun resumes cached histories.
"""
import concurrent.futures as cf,json,subprocess,time,datetime as dt,pathlib,urllib.parse
ROOT=pathlib.Path(__file__).resolve().parents[1]; D=ROOT/'data'; RAW=D/'raw'; THREADS=D/'threads'
AREAS=['10Y1001A1001A44P','10Y1001A1001A45N','10Y1001A1001A46L','10Y1001A1001A47J']
for p in (RAW,THREADS):p.mkdir(parents=True,exist_ok=True)
def fetch(url):
 for attempt in range(5):
  p=subprocess.run(['curl','--fail','--silent','--show-error','--location','--max-time','50',url],capture_output=True)
  try:
   if p.returncode:
    if b'429' in p.stderr:raise RuntimeError('Rate limited (429): pause import and reuse cached data')
    raise ValueError(p.stderr.decode()[:100])
   return json.loads(p.stdout)
  except RuntimeError:raise
  except Exception:
   if attempt==4:raise
   time.sleep(2**attempt)
def save(p,v):
 t=p.with_suffix('.tmp');t.write_text(json.dumps(v,ensure_ascii=False,separators=(',',':')));t.replace(p)
def url(base,args):return base+'?'+urllib.parse.urlencode(args,doseq=True)
def listed():
 out={};stop=None;page=0
 while True:
  args={'areas':AREAS,'messageTypes':1,'limit':1000,'includeOutdated':'true'}
  if stop:args['publicationStopDate']=stop
  path=RAW/f'umm-page-{page:03}.json'
  v=json.loads(path.read_text()) if path.exists() else fetch(url('https://ummapi.nordpoolgroup.com/messages',args))
  save(path,v);items=v.get('items',[])
  if not items:break
  before=len(out)
  for x in items:out[(x['messageId'],x['version'])]=x
  print('UMM page',page,'records',len(out),'oldest',items[-1]['publicationDate'],flush=True)
  if len(items)<1000:break
  t=dt.datetime.fromisoformat(items[-1]['publicationDate'].replace('Z','+00:00'))-dt.timedelta(microseconds=1)
  stop=t.isoformat(timespec='microseconds').replace('+00:00','Z');page+=1
  if len(out)==before:raise RuntimeError('Cursor did not advance')
 save(D/'latest.json',list(out.values()));return list(out.values())
def units(m):return m.get('productionUnits',[])+m.get('generationUnits',[])
def history(x):
 p=THREADS/(x['messageId']+'.json')
 if p.exists():return json.loads(p.read_text())
 v=fetch('https://ummapi.nordpoolgroup.com/messages/'+x['messageId'])
 if not isinstance(v,list) or not v:raise ValueError('Missing history '+x['messageId'])
 save(p,v);return v
def production():
 # API aggregates in Swedish calendar time. Query overlaps are deduplicated by timestampUTC.
 records={};now=dt.datetime.now(dt.timezone.utc)
 for y in range(2022,now.year+1):
  for mo in range(1,13):
   start=dt.datetime(y,mo,1,tzinfo=dt.timezone.utc)
   if start>now:continue
   end=dt.datetime(y+int(mo==12),mo%12+1,1,tzinfo=dt.timezone.utc)
   end=min(end,now)
   p=RAW/f'esett-{y}-{mo:02}.json'
   args={'mba':AREAS,'resolution':'day','start':start.isoformat(timespec='milliseconds').replace('+00:00','Z'),'end':end.isoformat(timespec='milliseconds').replace('+00:00','Z')}
   try:
    v=json.loads(p.read_text()) if p.exists() else fetch(url('https://api.opendata.esett.com/EXP16/Aggregate',args));save(p,v)
    for r in v:
     if isinstance(r,dict) and r.get('timestampUTC'):records[r['timestampUTC']]=r
   except Exception as e:print('eSett month unavailable',y,mo,str(e)[:100],flush=True)
 print('eSett days',len(records),flush=True);save(D/'production.json',sorted(records.values(),key=lambda x:x['timestampUTC']))
def main():
 latest=listed()
 groups={}
 for x in latest:groups.setdefault(x['messageId'],[]).append(x)
 # includeOutdated=true already returns versions. Only fetch incomplete chains.
 gaps={k:v[-1] for k,v in groups.items() if len({x['version'] for x in v})!=max(x['version'] for x in v)}
 errors=[]
 for i,(k,x) in enumerate(gaps.items()):
  try:
   v=history(x);groups[k]=v
  except Exception as e:
   errors.append(k);print('History incomplete',k,str(e),flush=True)
   if '429' in str(e):break
  time.sleep(1)
  print('Repair history',i+1,'/',len(gaps),flush=True)
 allrecords={(x['messageId'],x['version']):x for v in groups.values() for x in v}
 save(D/'messages.json',list(allrecords.values()))
 save(D/'import-meta.json',{'retrievedAt':dt.datetime.now(dt.timezone.utc).isoformat(),'historyErrors':errors,'threads':len(groups),'records':len(allrecords)})
 production()
if __name__=='__main__':main()
