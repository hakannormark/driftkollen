"""Normalize and audit source data; never generate synthetic observations."""
import json,pathlib,datetime as dt,collections
ROOT=pathlib.Path(__file__).resolve().parents[1]; D=ROOT/'data'
def read(n):return json.loads((D/n).read_text())
def stamp(t):
 if not t:return None
 return int(dt.datetime.fromisoformat(t.replace('Z','+00:00')).timestamp())
def units(m):return m.get('productionUnits',[])+m.get('generationUnits',[])
PARENTS={}
def unit(u):
 mapped=PARENTS.get(u.get('eic')) if not u.get('productionUnitEic') else None
 n=u.get('productionUnitName') or (mapped[1] if mapped else u['name']);e=u.get('productionUnitEic') or (mapped[0] if mapped else u.get('eic')) or n
 # Preserve generating unit identity to avoid incorrectly collapsing turbines.
 return {'id':e,'sub':u.get('eic') or e,'name':n,'generator':u.get('name') if u.get('productionUnitName') or mapped else None,'fuel':u.get('fuelType'), 'area':u.get('areaName'),'capacity':u.get('productionUnitInstalledCapacity',u.get('installedCapacity')), 'generatorCapacity':u.get('installedCapacity'),'periods':[[stamp(t.get('eventStart')),stamp(t.get('eventStop')),t.get('unavailableCapacity'),t.get('availableCapacity')] for t in u.get('timePeriods',[]) if t.get('eventStart') and t.get('eventStop')]}
raw=read('messages.json' if (D/'messages.json').exists() else 'latest.json')
# Detail cache can repair the publication-list records without extra requests.
allrecords={(x['messageId'],x['version']):x for x in raw}
for p in (D/'threads').glob('*.json'):
 for x in json.loads(p.read_text()):allrecords[(x['messageId'],x['version'])]=x
# Some migrated production records use a generator EIC in the parent field.
# Resolve only exact generator-to-parent links explicitly present in source records.
for x in sorted(allrecords.values(),key=lambda x:x.get('publicationDate','')):
 for u in x.get('generationUnits',[]):
  if u.get('eic') and u.get('productionUnitEic'):PARENTS[u['eic']]=(u['productionUnitEic'],u.get('productionUnitName',u['name']))
by=collections.defaultdict(list)
for x in allrecords.values():by[x['messageId']].append(x)
threads=[];invalid=0
for mid,ms in by.items():
 vs=[]
 for m in sorted(ms,key=lambda x:x['version']):
  us=[unit(u) for u in units(m)]
  if not us:continue
  vs.append({'v':m['version'],'pub':stamp(m.get('publicationDate')),'status':m.get('eventStatus'),'type':m.get('unavailabilityType'),'reason':m.get('unavailabilityReason',''),'remarks':m.get('remarks',''),'cancel':m.get('cancellationReason',''),'units':us})
 if not vs:invalid+=1;continue
 seen=[v['v'] for v in vs];complete=seen==list(range(1,max(seen)+1))
 threads.append({'id':mid,'publisher':ms[-1].get('publisherName',''),'complete':complete,'versions':vs})
production=read('production.json');valid=[r for r in production if r.get('total',0)>0]
# Exclude current Swedish calendar day because daily aggregates are still incomplete.
today=dt.datetime.now(dt.timezone(dt.timedelta(hours=1))).date().isoformat()
valid=[r for r in valid if r['timestamp'][:10]<today]
pris=read('pris.json')['items']
pris=[{k:r.get(k) for k in ['id','unitName','netElectricalCapacity','statusCode','commercialDate','shutdownDate','lifetimeFactor']} for r in pris]
metadata={'generatedAt':dt.datetime.now(dt.timezone.utc).isoformat(),'firstPublication':min(v['pub'] for t in threads for v in t['versions']),'lastPublication':max(v['pub'] for t in threads for v in t['versions']),'threadCount':len(threads),'versionCount':sum(len(t['versions']) for t in threads),'incompleteChains':sum(not t['complete'] for t in threads),'excludedNoUnits':invalid,'productionFirst':valid[0]['timestamp'][:10] if valid else None,'productionLast':valid[-1]['timestamp'][:10] if valid else None,'productionDays':len(valid)}
# Quantization to 0.001 MWh is only serialization precision, calculations use these source-derived values.
prod=[{'date':r['timestamp'][:10],'utc':r['timestampUTC'],**{k:round(r.get(k) or 0,3) for k in ['nuclear','hydro','wind','windOffshore','solar','thermal','other','energyStorage','total']}} for r in valid]
out={'meta':metadata,'threads':threads,'production':prod,'reactors':pris}
(D/'snapshot.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')))
(D/'audit.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2));print(json.dumps(metadata,indent=2));print('JSON bytes',(D/'snapshot.json').stat().st_size)
