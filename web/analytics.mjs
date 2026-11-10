// Nord Pool FuelType: 15 = OtherRenewable, 16 = Solar.
export const FUELS={14:['Kärnkraft','nuclear'],12:['Vattenkraft','hydro'],11:['Vattenkraft','hydro'],10:['Vattenkraft','hydro'],19:['Vindkraft','wind'],18:['Vindkraft','wind'],15:['Annan förnybar','thermal'],16:['Solkraft','solar']};
export const fuelKey=n=>FUELS[n]?.[1]||'thermal';
export const fuelName=k=>({nuclear:'Kärnkraft',hydro:'Vattenkraft',wind:'Vindkraft',solar:'Solkraft',thermal:'Övrig produktion',all:'Alla kraftslag'}[k]||k);
export function displayName(s){return s.replace(/Block\s*/gi,'').replace(/\s+/g,' ').replace(/^FORSMARK-/,'Forsmark ').replace(/^OSKARSHAMN-/,'Oskarshamn ').replace(/^RINGHALS-/,'Ringhals ')}
export function makeEvents(data){
 let events=[];
 const aliases=data.unitProduction?.meta?.productionUnitAliases||{};
 for(const t of data.threads){
  const versions=t.versions.map(v=>({...v,units:v.units.map(u=>aliases[u.id]?{...u,sourceId:u.id,id:aliases[u.id],sub:u.sub===u.id?aliases[u.id]:u.sub}:u)}));
  const ids=new Set(versions.flatMap(v=>v.units.map(u=>u.id)));
  for(const id of ids){
   const vs=versions.map(v=>{const us=v.units.filter(u=>u.id===id);if(!us.length)return null;const ps=us.flatMap(u=>u.periods).filter(p=>p[0]&&p[1]&&p[1]>p[0]);if(!ps.length)return null;return {...v,units:us,start:Math.min(...ps.map(p=>p[0])),end:Math.max(...ps.map(p=>p[1])),mw:Math.max(...ps.map(p=>Number(p[2])||0))}}).filter(Boolean).sort((a,b)=>a.v-b.v);
   if(!vs.length)continue;
   const last=vs.at(-1),u=last.units[0];
   events.push({id:t.id,key:t.id+'|'+id,unit:id,name:displayName(u.name),fuel:fuelKey(u.fuel),area:u.area||'—',publisher:t.publisher,versions:vs,last,first:vs[0],start:last.start,end:last.end,type:last.type,cancelled:last.status===3,complete:t.complete&&vs[0].v===1&&vs.length===t.versions.length});
  }
 }
 return events;
}
export function selectEvents(events,f){return events.filter(e=>(!f.area||f.area==='all'||e.area===f.area)&&(f.fuel==='all'||e.fuel===f.fuel)&&(!f.unit||e.unit===f.unit)&&(!f.type||e.type===+f.type)&&e.start<f.to&&e.end>f.from)}
export function compare(e,{baseline='first',tolerance=1,now=Date.now()/1000}={}){
 const b=baseline==='prestart'?[...e.versions].reverse().find(v=>v.pub<=e.first.start):e.first;
 const eligible=!!b&&e.complete&&!e.cancelled&&e.end<=now&&e.start<now;
 const delta=b?(e.end-b.end)/3600:null;
 const durationDelta=b?((e.end-e.start)-(b.end-b.start))/3600:null;
 const startDelta=b?(e.start-b.start)/3600:null;
 const changes=[];
 for(let i=1;i<e.versions.length;i++){const old=e.versions[i-1],v=e.versions[i],hours=(v.end-old.end)/3600;if(hours>tolerance)changes.push({v:v.v,pub:v.pub,old:old.end,end:v.end,hours,lead:(old.end-v.pub)/3600})}
 return {baseline:b,eligible,delta,durationDelta,startDelta,durationHeld:eligible&&Math.abs(durationDelta)<=tolerance,durationExtended:eligible&&durationDelta>tolerance,durationEarlier:eligible&&durationDelta< -tolerance,onTime:eligible&&Math.abs(delta)<=tolerance,extended:eligible&&delta>tolerance,earlier:eligible&&delta< -tolerance,changes};
}
export function summarize(events,opts={}){
 const active=events.filter(e=>!e.cancelled),comp=active.map(e=>compare(e,opts)),eligible=comp.filter(c=>c.eligible),changes=comp.flatMap(c=>c.changes);
 const extensions=eligible.filter(c=>c.extended).map(c=>c.delta),tolerance=opts.tolerance??1,now=opts.now??Date.now()/1000;
 const excluded={ongoing:0,future:0,incomplete:0,noBaseline:0};
 // Mutually exclusive reasons; ongoing/future outcomes are not yet available.
 comp.forEach((c,i)=>{if(c.eligible)return;const e=active[i];if(e.start>=now)excluded.future++;else if(e.end>now)excluded.ongoing++;else if(!e.complete)excluded.incomplete++;else excluded.noBaseline++});
 const shiftDistribution=[
  {kind:'earlier',count:eligible.filter(c=>c.earlier).length},
  {kind:'held',count:eligible.filter(c=>c.onTime).length},
  ...[[tolerance,24],[Math.max(tolerance,24),168],[Math.max(tolerance,168),720],[Math.max(tolerance,720),Infinity]].filter(([from,to])=>to>from).map(([from,to])=>({kind:'later',from,to,count:extensions.filter(h=>h>from&&h<=to).length}))
 ];
 return {durationHeld:eligible.filter(c=>c.durationHeld).length,durationExtended:eligible.filter(c=>c.durationExtended).length,durationEarlier:eligible.filter(c=>c.durationEarlier).length,count:active.length,cancelled:events.length-active.length,eligible:eligible.length,onTime:eligible.filter(c=>c.onTime).length,extended:extensions.length,earlier:eligible.filter(c=>c.earlier).length,late:changes.filter(c=>c.lead<24).length,after:changes.filter(c=>c.lead<0).length,changes:changes.length,incomplete:events.filter(e=>!e.complete).length,
  medianExtension:median(extensions),meanExtension:extensions.length?extensions.reduce((a,b)=>a+b,0)/extensions.length:null,maxExtension:extensions.length?Math.max(...extensions):null,
  overWeek:extensions.filter(h=>h>168).length,overMonth:extensions.filter(h=>h>720).length,shiftDistribution,excluded};
}
export function median(xs){if(!xs.length)return null;let a=[...xs].sort((a,b)=>a-b),m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2}
// Preserve every reported plan. Duration extensions and calendar shifts are
// distinct; shortening and then extending again must not be added to net growth.
export function revisionSeries(event,tolerance=1){
 let extensionCount=0,endPushCount=0,shorteningCount=0;
 const rows=event.versions.map((v,i)=>{
  const old=event.versions[i-1],hours=(v.end-v.start)/3600;
  const delta=old?hours-(old.end-old.start)/3600:0;
  const endDelta=old?(v.end-old.end)/3600:0,startDelta=old?(v.start-old.start)/3600:0;
  const consecutive=!!old&&v.v===old.v+1;
  const extension=consecutive&&delta>tolerance,shortening=consecutive&&delta< -tolerance;
  if(extension)extensionCount++;if(shortening)shorteningCount++;
  if(consecutive&&endDelta>tolerance)endPushCount++;
  return {version:v.v,pub:v.pub,start:v.start,end:v.end,hours,delta,endDelta,startDelta,lead:old?(old.end-v.pub)/3600:null,consecutive,extension,shortening,extensionNumber:extension?extensionCount:null};
 });
 const first=rows[0],last=rows.at(-1);
 return {rows,first,last,extensionCount,endPushCount,shorteningCount,netHours:last.hours-first.hours,ratio:first.hours>0?last.hours/first.hours:null,complete:event.complete};
}
// Integrate the maximum overlapping unavailability per generating unit. Sum distinct
// generators within a station, bounded by the reported station capacity. Whole-station
// records are combined by max, never added to their own generators.
export function lossSegments(events,from,to){
 const parents=new Map();
 for(const e of events){if(e.cancelled)continue;for(const u of e.last.units){for(const p of u.periods){const a=Math.max(from,p[0]),b=Math.min(to,p[1]),mw=Number(p[2]);if(!(b>a&&mw>=0))continue;let group=parents.get(u.id);if(!group)parents.set(u.id,group={capacity:0,changes:[]});group.capacity=Math.max(group.capacity,+u.capacity||0);const token=e.id+'|'+u.sub+'|'+p.join(',');const sub=u.sub===u.id?'whole':u.sub;group.changes.push({t:a,token,sub,mw,capacity:+u.capacity||0,add:true},{t:b,token,sub,mw,capacity:+u.capacity||0,add:false})}}}
 let segments=[];
 for(const group of parents.values()){
  const changes=group.changes.sort((a,b)=>a.t-b.t),active=new Map();let prev=changes[0]?.t;
  for(let i=0;i<changes.length;){const time=changes[i].t;if(time>prev&&active.size){const subs=new Map();for(const r of active.values())subs.set(r.sub,Math.max(subs.get(r.sub)||0,r.mw));let parts=0;for(const [s,n]of subs)if(s!=='whole')parts+=n;let mw=Math.max(subs.get('whole')||0,parts),capacity=Math.max(...[...active.values()].map(r=>r.capacity));if(capacity)mw=Math.min(mw,capacity);if(mw)segments.push([prev,time,mw])}while(i<changes.length&&changes[i].t===time){const r=changes[i++];if(r.add)active.set(r.token,r);else active.delete(r.token)}prev=time}
 }
 return segments;
}
export function bins(segments,from,to,n=12){const w=(to-from)/n,out=Array(n).fill(0);for(const [a,b,mw]of segments){let i=Math.max(0,Math.floor((a-from)/w));while(i<n&&from+i*w<b){let hours=Math.max(0,Math.min(b,from+(i+1)*w)-Math.max(a,from+i*w))/3600;out[i]+=hours*mw/1000;i++}}return out}
export function productionIn(data,from,to){return data.production.filter(r=>Date.parse(r.utc)/1000>=from&&Date.parse(r.utc)/1000<to)}
const calendarDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'});
export function measuredPlantRows(unit,f){
 if(!unit)return [];
 return unit.days.filter(([s])=>s>=f.from&&s<Math.min(f.to,f.now??Infinity)).map(([s,mwh,hours,generators])=>{
  const date=calendarDate.format(new Date(s*1000));
  return {date,stamp:s,mwh,hours,generators,complete:generators>=unit.expectedGenerators&&Math.abs(hours-dayHours(date))<.0001&&s+hours*3600<=Math.min(f.to,f.now??Infinity)};
 });
}
// Compare the same complete-day observations used in each plant's detail view.
// A missing series is null energy, while measured zero production remains zero.
export function productionByFuel(data,events,f,fuel){
 const periodHours=Math.max(0,(Math.min(f.to,f.now??Infinity)-f.from)/3600);
 return (data.unitProduction?.units||[]).filter(u=>fuelKey(u.fuel)===fuel).map(unit=>{
  const name=events.find(e=>e.unit===unit.id)?.name||displayName(unit.name);
  const rows=measuredPlantRows(unit,f).filter(r=>r.complete),hours=rows.reduce((a,r)=>a+r.hours,0);
  const mwh=rows.length?rows.reduce((a,r)=>a+r.mwh,0):null;
  return {id:unit.id,name,mwh,hours,capacity:plantCapacity(data,unit,rows),days:rows.length,meanMW:hours?mwh/hours:null,periodHours,
   first:rows[0]?.date,last:rows.at(-1)?.date,generators:unit.expectedGenerators};
 }).sort((a,b)=>(b.mwh??-Infinity)-(a.mwh??-Infinity)||a.name.localeCompare(b.name,'sv'));
}
const capacityIndexes=new WeakMap();
export function capacityReference(data,unit){
 const key=s=>displayName(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const reactor=unit.fuel===14?(data.reactors||[]).find(r=>key(r.unitName)===key(unit.name)):null;
 if(reactor?.netElectricalCapacity>0)return {mw:reactor.netElectricalCapacity,source:'IAEA PRIS · aktuell/sista nettoeffekt',reactor};
 let index=capacityIndexes.get(data.threads||data);
 if(!index){index=new Map();for(const t of data.threads||[])for(const v of t.versions)for(const u of v.units){if(!(u.capacity>0))continue;const old=index.get(u.id);if(!old||v.pub>old.pub)index.set(u.id,{mw:u.capacity,pub:v.pub,source:'UMM · rapporterad anläggningseffekt (netto ej verifierat)'});}capacityIndexes.set(data.threads||data,index);}
 const ids=[unit.id,...Object.entries(data.unitProduction?.meta?.productionUnitAliases||{}).filter(([,canonical])=>canonical===unit.id).map(([source])=>source)];
 return ids.map(id=>index.get(id)).filter(Boolean).sort((a,b)=>b.pub-a.pub)[0]||{mw:null,source:'Referenseffekt saknas'};
}
// A covered-day reference calculation, never an official historical capacity factor.
// Missing days are excluded from both numerator and denominator. Reactor own-use
// after permanent shutdown is not used to calculate an operating capacity factor.
export function plantCapacity(data,unit,rows){
 const reference=capacityReference(data,unit),r=reference.reactor;
 const covered=rows.filter(d=>d.complete&&(!r?.commercialDate||d.date>=r.commercialDate.slice(0,10))&&(!r?.shutdownDate||d.date<=r.shutdownDate.slice(0,10)));
 const hours=covered.reduce((s,d)=>s+d.hours,0),mwh=covered.reduce((s,d)=>s+d.mwh,0);
 return {...reference,hours,factor:reference.mw>0&&hours>0?mwh/(reference.mw*hours):null};
}
export function nuclearFleetCapacity(data,days){
 let energy=0,denominator=0,hours=0;
 for(const p of days){
  if(!Number.isFinite(p.nuclear))continue;
  const mw=(data.reactors||[]).filter(r=>r.netElectricalCapacity>0&&(!r.commercialDate||p.date>=r.commercialDate.slice(0,10))&&(!r.shutdownDate||p.date<=r.shutdownDate.slice(0,10))).reduce((s,r)=>s+r.netElectricalCapacity,0);
  if(!(mw>0))continue;const h=dayHours(p.date);hours+=h;energy+=p.nuclear;denominator+=mw*h;
 }
 return {hours,mw:hours?denominator/hours:null,factor:denominator?energy/denominator:null};
}
export function methodAudit(data,events,f){
 const selected=selectEvents(events,f),series=(data.unitProduction?.units||[]).filter(u=>(!f.unit||u.id===f.unit)&&(f.fuel==='all'||fuelKey(u.fuel)===f.fuel)&&(!f.area||f.area==='all'||events.some(e=>e.unit===u.id&&e.area===f.area)));
 let days=0,first=null,last=null;
 for(const u of series)for(const r of measuredPlantRows(u,f))if(r.complete){days++;if(first===null||r.date<first)first=r.date;if(last===null||r.date>last)last=r.date;}
 return {chains:selected.length,versions:selected.reduce((n,e)=>n+e.versions.length,0),incomplete:selected.filter(e=>!e.complete).length,eligible:summarize(selected,f).eligible,plants:series.length,days,first,last};
}
// eSett's aggregate rows have no plant identifier. Plant rows come only from A73.
export function productionSelection(data,events,f){
 const selected=f.unit?events.find(e=>e.unit===f.unit):null;
 const measured=f.unit?data.unitProduction?.units.find(u=>u.id===f.unit):null;
 const name=selected?.name||displayName(measured?.name||'Vald anläggning'),fuel=selected?.fuel||(measured?fuelKey(measured.fuel):null),key=s=>displayName(s).toLowerCase().replace(/[^a-z0-9]/g,'');
 const reactors=data.reactors.filter(r=>r.lifetimeFactor&&(f.unit?fuel==='nuclear'&&key(r.unitName)===key(name):f.fuel==='all'||f.fuel==='nuclear'));
 const observed=measuredPlantRows(measured,f),rows=f.unit?observed.filter(r=>r.complete):productionIn(data,f.from,f.to);
 return {name,fuel,plant:!!f.unit,rows,reactors,measured,observed};
}
export function productionExport(data,events,f){
 const selection=productionSelection(data,events,f);
 if(selection.plant&&selection.rows.length)return {kind:'entsoe',rows:[['Datum CET/CEST','Anläggning','Uppmätt nettoproduktion MWh','Täckta timmar','Redovisade generatorer','Omfattning','Källa','Hämtad'],...selection.rows.map(p=>[p.date,selection.name,p.mwh,p.hours,p.generators,'Samtliga generatorer som ingår i den hämtade A73-serien. Små enheter kan saknas.','ENTSO-E A73 16.1.A',data.unitProduction.meta.generatedAt])]};
 if(selection.plant)return {kind:'pris',rows:[['Reaktor','Rapportår','Period','Kapacitetsfaktor %','Energitillgänglighet %','El levererad TWh','Källa'],...selection.reactors.map(r=>[displayName(r.unitName),r.lifetimeFactor.reportYear,'Livstid',r.lifetimeFactor.loadFactor,r.lifetimeFactor.availabilityFactor,r.lifetimeFactor.lifetimeGeneration,`https://pris-stats.iaea.org/reactor/${r.id}`])]};
 return {kind:'produktion',rows:[['Datum CET/CEST','Dygnets timmar','Kärnkraft MWh','Vattenkraft MWh','Vind inkl havsbaserad MWh','Solkraft MWh','Värmekraft MWh','Övrig MWh','Energilager MWh','Total MWh','Källa','Område'],...selection.rows.map(p=>[p.date,dayHours(p.date),p.nuclear,p.hydro,p.wind+p.windOffshore,p.solar,p.thermal,p.other,p.energyStorage,p.total,'eSett EXP16 Aggregate','Hela Sverige'])]};
}
export function dayHours(date){const start=new Date(date+'T12:00:00Z');const y=start.getUTCFullYear(),m=start.getUTCMonth(); // EU DST: last Sunday in March/October.
 const lastSunday=month=>{const d=new Date(Date.UTC(y,month+1,0));return d.getUTCDate()-d.getUTCDay()};
 if(m===2&&start.getUTCDate()===lastSunday(2))return 23;if(m===9&&start.getUTCDate()===lastSunday(9))return 25;return 24;
}
