import {LIVE_AREA_CONFIG,LIVE_CONNECTIONS} from '../web/live-zones.mjs';
import {estimateSolar,solarWeatherUrl} from './solar-model.mjs';
import {persistentLive} from './data-service.mjs';
// Fixed upstream endpoints only. Credentials and raw upstream errors never leave this module.
export const OPERATOR_PAGE='https://group.vattenfall.com/se/var-verksamhet/vara-energislag/karnkraft/aktuell-karnkraftsproduktion';
export const OPERATOR_REACTORS=['FORSMARK-1','FORSMARK-2','FORSMARK-3','RINGHALS-3','RINGHALS-4','OSKARSHAMN-3'];
const LIVE_COUNTRY='10YSE-1--------K';
const LIVE_ZONES=Object.fromEntries(Object.entries(LIVE_AREA_CONFIG).map(([area,c])=>[area,c.id]));
const LIVE_FUELS={B01:'Biomassa',B04:'Gas',B05:'Kol',B06:'Olja',B09:'Geotermi',B10:'Pumpkraft',B11:'Strömkraft',B12:'Magasinsvattenkraft',B14:'Kärnkraft',B15:'Annan förnybar',B16:'Solkraft',B17:'Avfall',B18:'Vindkraft till havs',B19:'Vindkraft på land',B20:'Övrigt'};
const liveMemory=new Map(),livePending=new Map(),liveFailures=new Map();
const liveTag=(xml,name)=>{const n=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return xml.match(new RegExp('<(?:[\\w-]+:)?'+n+'(?:\\s[^>]*)?>([^<]*)</(?:[\\w-]+:)?'+n+'>'))?.[1]?.trim()??''};
const liveBlocks=(xml,name)=>[...xml.matchAll(new RegExp('<(?:[\\w-]+:)?'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?'+name+'>','g'))].map(m=>m[1]);
const liveStamp=s=>Date.parse(s+(s&&!/[zZ]|[+-]\d\d:\d\d$/.test(s)?'Z':''))/1000;
export function parseLiveXml(xml,{kind}={}){
 if(typeof xml!=='string'||xml.length>2000000||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('invalid_document');
 const blocks=liveBlocks(xml,'TimeSeries');
 if(!blocks.length){if(liveTag(xml,'code')==='999'&&/no matching data/i.test(liveTag(xml,'text')))return [];throw Error('source_rejected')}
 if((xml.match(/<(?:[\w-]+:)?TimeSeries(?:\s|>)/g)||[]).length!==blocks.length)throw Error('truncated_document');
 return blocks.map(s=>{
  const unit=liveTag(s,kind==='price'?'price_Measure_Unit.name':'quantity_Measure_Unit.name'),currency=liveTag(s,'currency_Unit.name'),curve=liveTag(s,'curveType');
  if(unit!==(kind==='price'?'MWH':'MAW')||kind==='price'&&currency!=='EUR'||!['A01','A03'].includes(curve))throw Error('unsupported_series');
  const fuel=liveTag(s,'psrType'),direction=liveTag(s,'inBiddingZone_Domain.mRID')?'generation':'consumption',points=[];
  for(const p of liveBlocks(s,'Period')){
   const start=liveStamp(liveTag(p,'start')),end=liveStamp(liveTag(p,'end')),r=liveTag(p,'resolution').match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/),step=r?Number(r[1]||0)*3600+Number(r[2]||0)*60+Number(r[3]||0):0;
   if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||step<=0||step>3600)throw Error('invalid_period');
   const ps=liveBlocks(p,'Point').map(q=>({position:Number(liveTag(q,'position')),raw:liveTag(q,kind==='price'?'price.amount':'quantity')})).sort((a,b)=>a.position-b.position);
   for(let i=0;i<ps.length;i++){
    const q=ps[i],a=start+(q.position-1)*step,b=curve==='A03'?(i+1<ps.length?start+(ps[i+1].position-1)*step:end):Math.min(a+step,end);
    if(!Number.isInteger(q.position)||q.position<1||a>=end||b<=a)throw Error('invalid_position');
    if(q.raw==='')continue;const mw=Number(q.raw);if(!Number.isFinite(mw))throw Error('invalid_quantity');
    points.push([a,Math.min(b,end),mw]);
   }
  }
  return {fuel,name:LIVE_FUELS[fuel]||fuel,direction,currency,points,...(kind==='price'?{sequence:liveTag(s,'classificationSequence_AttributeInstanceComponent.position'),contract:liveTag(s,'contract_MarketAgreement.type')}:{} )};
 });
}
export function liveIntervals(series,from,to){
 const map=new Map();
 for(const s of series)for(const [a,b,mw] of s.points){for(let t=Math.max(from,Math.ceil(a/900)*900);t+900<=Math.min(b,to);t+=900){const old=map.get(t);if(old!==undefined&&Math.abs(old-mw)>.0001)throw Error('conflicting_series');map.set(t,mw)}}
 return map;
}
// entsoe-py distinguishes Germany's SDAC auction (sequence 1) from secondary
// local auctions. Never merge their different prices into the same quarter.
export function dayAheadPriceIntervals(series,area,from,to){
 const selected=series.filter(s=>(!s.contract||s.contract==='A01')&&(area!=='DELU'||s.sequence==='1'));
 return liveIntervals(selected,from,to);
}
export function combineLiveSystem(generation,loads,{from,to,now}={}){
 const gen=generation.filter(s=>s.direction==='generation'),fuels=[...new Set(gen.map(s=>s.fuel))].sort();
 const maps=fuels.map(f=>liveIntervals(gen.filter(s=>s.fuel===f),from,to)),load=liveIntervals(loads,from,to),rows=[];
 for(let t=from;t+900<=Math.min(to,now);t+=900){const values=maps.map(m=>m.get(t)??null),complete=values.length>0&&values.every(v=>v!==null);rows.push({start:t,end:t+900,values,total:complete?values.reduce((a,b)=>a+b,0):null,load:load.get(t)??null})}
 return {fuels:fuels.map(f=>({code:f,name:LIVE_FUELS[f]||f})),rows,scope:'Publicerade produktionsslag i landserien; täckningen kan variera. Pumpförbrukning ingår inte i produktionssumman.'};
}
export function normalizeLiveFlows(records,now=Date.now()/1000){
 const valid=records.filter(r=>r.power_unit==='MW'&&Number.isFinite(r.power)&&Number.isFinite(liveStamp(r.start_time_utc))&&liveStamp(r.start_time_utc)<=now);
 const times=[...new Set(valid.map(r=>liveStamp(r.start_time_utc)))].sort((a,b)=>b-a);
 const expected=['FI|SE1','NO4|SE1','SE1|SE2','NO3|SE2','NO4|SE2','SE2|SE3','DK1|SE3','FI|SE3','NO1|SE3','SE3|SE4','DELU|SE4','DK2|SE4','LT|SE4','PL|SE4'];
 const snapshots=times.map(t=>{const map=new Map();for(const r of valid.filter(r=>liveStamp(r.start_time_utc)===t)){if(!/^SE[1-4]$/.test(r.from_bidding_zone)&&!/^SE[1-4]$/.test(r.to_bidding_zone))continue;const pair=[r.from_bidding_zone,r.to_bidding_zone].sort().join('|');if(map.has(pair))throw Error('duplicate_flow');map.set(pair,{from:r.power>=0?r.from_bidding_zone:r.to_bidding_zone,to:r.power>=0?r.to_bidding_zone:r.from_bidding_zone,mw:Math.abs(r.power)})}return {time:t,edges:[...map.values()],complete:expected.every(p=>map.has(p)),missing:expected.filter(p=>!map.has(p))}});
 const best=snapshots.find(s=>s.complete)||snapshots[0];if(!best)return {time:null,edges:[],complete:false,netExport:null,missing:expected};
 return {...best,newestTime:times[0],netExport:best.complete?best.edges.reduce((sum,e)=>sum+(/^SE[1-4]$/.test(e.from)&&!/^SE[1-4]$/.test(e.to)?e.mw:!/^SE[1-4]$/.test(e.from)&&/^SE[1-4]$/.test(e.to)?-e.mw:0),0):null};
}
export function normalizeLiveFrequency(d,now){
 const start=Number(d.StartPointUTC)/1000,end=Number(d.EndPointUTC)/1000,step=Number(d.PeriodTickMs)/1000,values=d.Measurements;
 if(!Array.isArray(values)||!values.length||values.some(v=>!Number.isFinite(v)||v<45||v>55)||step!==60||!Number.isFinite(start)||!Number.isFinite(end)||Math.abs(start+(values.length-1)*step-end)>step*1.1||end>now+60)throw Error('frequency_timeline_unverified');
 return {time:end,value:values.at(-1),points:values.map((v,i)=>[start+i*step,v])};
}
export function selectSwedishFlows(d,area){
 const edges=d.edges.filter(e=>e.from===area||e.to===area),expected=LIVE_CONNECTIONS.filter(p=>p.includes(area));
 const complete=expected.every(p=>edges.some(e=>p.includes(e.from)&&p.includes(e.to)));
 return {...d,edges,complete,netExport:complete?edges.reduce((s,e)=>s+(e.from===area?e.mw:-e.mw),0):null,scopeLimited:false};
}
export function regionalFlowSnapshot(pairs,{area,from,to,now}){
 const expected=LIVE_CONNECTIONS.filter(p=>p.includes(area)),valid=pairs.filter(p=>p.forward?.size&&p.reverse?.size);
 let time=null;
 for(let t=Math.floor(Math.min(to,now)/900)*900-900;t>=from;t-=900)if(valid.length&&valid.every(p=>p.forward.has(t)&&p.reverse.has(t))){time=t;break;}
 const edges=time===null?[]:valid.map(p=>{const signed=p.forward.get(time)-p.reverse.get(time);return {from:signed>=0?p.from:p.to,to:signed>=0?p.to:p.from,mw:Math.abs(signed)};});
 const complete=edges.length===expected.length,missing=expected.filter(p=>!edges.some(e=>p.includes(e.from)&&p.includes(e.to))).map(p=>p.join(' → '));
 return {area,time,edges,complete,missing,scopeLimited:true,netExport:complete?edges.reduce((s,e)=>s+(e.from===area?e.mw:-e.mw),0):null};
}
async function fetchRegionalFlows(area,env,{now,from,to,fetchedAt}){
 const expected=LIVE_CONNECTIONS.filter(p=>p.includes(area));if(!LIVE_ZONES[area])throw Error('unknown_area');
 const pairs=await Promise.all(expected.map(async([a,b])=>{
  try{const series=await Promise.all([liveEntsoe({documentType:'A11',out_Domain:LIVE_ZONES[a],in_Domain:LIVE_ZONES[b]},env,from,to),liveEntsoe({documentType:'A11',out_Domain:LIVE_ZONES[b],in_Domain:LIVE_ZONES[a]},env,from,to)]);
   return {from:a,to:b,forward:liveIntervals(series[0],from,to),reverse:liveIntervals(series[1],from,to)};
  }catch{return {from:a,to:b};}
 }));
 return {fetchedAt,...regionalFlowSnapshot(pairs,{area,from,to,now}),source:'ENTSO-E A11 · fysiska flöden för områdets förbindelser inom kartutsnittet'};
}
export function normalizeBackupPrices(rows){
 if(!Array.isArray(rows)||!rows.length)throw Error('invalid_price_feed');
 const points=rows.map(r=>({start:Date.parse(r.time_start)/1000,end:Date.parse(r.time_end)/1000,value:typeof r.EUR_per_kWh==='number'?r.EUR_per_kWh*1000:NaN}));
 if(points.some(p=>!Number.isFinite(p.start)||!Number.isFinite(p.end)||!Number.isFinite(p.value)||p.end<=p.start)||new Set(points.map(p=>p.start)).size!==points.length)throw Error('invalid_price_feed');return points.sort((a,b)=>a.start-b.start);
}
export function parseVattenfallProduction(html){
 const allowed={F1:'FORSMARK-1',F2:'FORSMARK-2',F3:'FORSMARK-3',R3:'RINGHALS-3',R4:'RINGHALS-4'},units=[];
 for(const m of html.matchAll(/<script[^>]*data-json-data[^>]*>([\s\S]*?)<\/script>/gi)){const d=JSON.parse(m[1]);if(!['Forsmark','Ringhals'].includes(d.powerPlant))continue;const time=Date.parse(d.timestamp)/1000;if(!Number.isFinite(time))throw Error('operator_time_missing');for(const r of d.blockProductionDataList||[]){if(!allowed[r.name]||r.unit!=='MW'||!Number.isFinite(r.production)||r.production<0||r.production>2000)throw Error('operator_value_invalid');units.push({reactor:allowed[r.name],mw:r.production,time,source:'Vattenfall',url:OPERATOR_PAGE})}}
 if(units.length!==5||new Set(units.map(u=>u.reactor)).size!==5)throw Error('operator_series_incomplete');return units;
}
export function swedishSourceStamp(local){
 if(/[zZ]|[+-]\d\d:\d\d$/.test(local))return Date.parse(local)/1000;
 const utc=Date.parse(local+'Z')/1000,format=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}),matches=[utc-3600,utc-7200].filter(t=>format.format(new Date(t*1000)).replace(' ','T')===local.slice(0,19));return matches.length===1?matches[0]:null;
}
export function parseOkgProduction(d){if(!Number.isFinite(d.value)||d.value<0||d.value>2000||typeof d.valueDate!=='string')throw Error('operator_value_invalid');return {reactor:'OSKARSHAMN-3',mw:d.value,time:swedishSourceStamp(d.valueDate),source:'OKG',url:'https://okg.se/var-verksamhet/kontrollrummet/'};}
const validOperatorUnit=u=>OPERATOR_REACTORS.includes(u?.reactor)&&Number.isFinite(u.mw)&&u.mw>=0&&u.mw<=2000;
const verifiedOperatorTime=(u,now)=>Number.isFinite(u?.time)&&u.time<=now+300;
export function operatorCoverage(d,now){return d?.units?.filter(u=>validOperatorUnit(u)&&verifiedOperatorTime(u,now)&&now-u.time<=1800&&!u.retained).length||0;}
export function mergeOperatorReadings(previous,incoming,{now=Date.now()/1000}={}){
 const old=new Map((previous?.units||[]).filter(u=>validOperatorUnit(u)&&(!Number.isFinite(u.time)||verifiedOperatorTime(u,now))).map(u=>[u.reactor,u]));
 const errors=[...(incoming?.errors||[])],fresh=new Map(),duplicates=new Set();
 for(const unit of incoming?.units||[]){
  if(!validOperatorUnit(unit)||Number.isFinite(unit.time)&&!verifiedOperatorTime(unit,now)){errors.push('operator_reading_invalid');continue;}
  if(fresh.has(unit.reactor)||duplicates.has(unit.reactor)){fresh.delete(unit.reactor);duplicates.add(unit.reactor);errors.push('operator_duplicate_reading');continue;}
  fresh.set(unit.reactor,unit);
 }
 const units=OPERATOR_REACTORS.flatMap(id=>{
  const candidate=fresh.get(id),before=old.get(id),knownBefore=verifiedOperatorTime(before,now),knownNew=verifiedOperatorTime(candidate,now);
  if(candidate&&(!before||knownNew&&(!knownBefore||candidate.time>=before.time)||!knownBefore&&!knownNew))return [{...candidate,retained:!!candidate.retained}];
  if(before){if(knownNew&&knownBefore&&candidate.time<before.time){errors.push('operator_older_reading');return [{...before}];}return [{...before,retained:true}];}return [];
 });
 if(units.some(u=>u.retained))errors.push('operator_readings_retained');
 if(units.some(u=>!verifiedOperatorTime(u,now)))errors.push('operator_time_missing');
 if(units.some(u=>verifiedOperatorTime(u,now)&&now-u.time>1800))errors.push('operator_readings_stale');
 if(units.length<OPERATOR_REACTORS.length)errors.push('operator_series_incomplete');
 return {...incoming,units,errors:[...new Set(errors)],status:!units.length?'unavailable':errors.length?'partial':'ok'};
}
// Workers rejects redirect:'error' before sending a request. Manual mode keeps
// credentials on the fixed original host; every 3xx is rejected below.
async function liveRead(url,format='json',timeoutMs=25000){
 const r=await fetch(url,{headers:{Accept:format==='xml'?'application/xml':format==='html'?'text/html':'application/json',...(format==='html'?{'User-Agent':'Driftkollen/1.0 (+https://github.com/hakannormark/driftkollen)'}:{})},redirect:'manual',signal:AbortSignal.timeout(timeoutMs)});
 if(!r.ok)throw Error(r.status===401||r.status===403?'source_access_denied':r.status===429?'source_rate_limit':'source_unavailable');
 const body=await r.text();if(body.length>2000000)throw Error('response_too_large');return format==='json'?JSON.parse(body):body;
}
async function liveMapLimit(items,limit,fn){const results=Array(items.length);let cursor=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(cursor<items.length){const i=cursor++;results[i]=await fn(items[i]);}}));return results;}
const liveDate=d=>new Date(d*1000).toISOString().slice(0,10),liveApiDate=d=>new Date(d*1000).toISOString().slice(0,16).replace(/[-T:]/g,'');
async function liveEntsoe(params,env,start,end,timeoutMs=25000){
 if(!env.ENTSOE_TOKEN)throw Error('entsoe_not_configured');
 const url=new URL('https://web-api.tp.entsoe.eu/api');for(const [k,v]of Object.entries({...params,periodStart:liveApiDate(start),periodEnd:liveApiDate(end),securityToken:env.ENTSOE_TOKEN}))url.searchParams.set(k,v);
 return parseLiveXml(await liveRead(url,'xml',timeoutMs),{kind:params.documentType==='A44'?'price':'power'});
}
export async function fetchLivePart(kind,env,{now=Date.now()/1000,baseline='2026-11-02T00:00:00Z',area='all',operatorReader=liveRead}={}){
 const fetchedAt=now,today=Math.floor(now/86400)*86400,from=Math.floor((now-24*3600)/900)*900,to=Math.floor(now/900)*900;
 if(env?.DRIFT_READ_TOKEN){const stored=await persistentLive(kind,['system','flows'].includes(kind)?area:'all',env),ttl={system:300,flows:900,prices:900,solar:1800,operators:60}[kind];if(stored?.fetchedAt&&ttl&&now-stored.fetchedAt<ttl)return {...stored,persisted:true};}
 if(kind==='solar')return estimateSolar(await liveRead(solarWeatherUrl()),{now});
 if(kind==='system'){
  const domain=area==='all'?LIVE_COUNTRY:LIVE_ZONES[area];if(!domain)throw Error('unknown_area');const days=[today-86400,today];const g=[],l=[],errors=[];
  await Promise.all(days.map(async d=>{const rs=await Promise.allSettled([liveEntsoe({documentType:'A75',processType:'A16',in_Domain:domain},env,d,d+86400),liveEntsoe({documentType:'A65',processType:'A16',outBiddingZone_Domain:domain},env,d,d+86400)]);rs.forEach((r,i)=>{if(r.status==='fulfilled')(i?l:g).push(...r.value);else errors.push(i?'load':'generation')})}));
  if(!g.length&&!l.length)throw Error(env.ENTSOE_TOKEN?'generation_load_unavailable':'entsoe_not_configured');
  return {fetchedAt,area,...combineLiveSystem(g,l,{from,to,now}),scope:area==='all'?'Hela Sverige · publicerade kraftslag':LIVE_AREA_CONFIG[area].name+' · områdets publicerade kraftslag',errors:[...new Set(errors)],source:'ENTSO-E A75/A65 · realiserad produktion och last, preliminära periodvärden'};
 }
 if(kind==='prices'){
  const areas=await liveMapLimit(Object.entries(LIVE_ZONES),5,async([area,id])=>{try{const series=await liveEntsoe({documentType:'A44',in_Domain:id,out_Domain:id,'contract_MarketAgreement.type':'A01',...(area==='DELU'?{'classificationSequence_AttributeInstanceComponent.position':'1'}:{})},env,today-86400,today+2*86400,20000),points=[...dayAheadPriceIntervals(series,area,today-86400,today+2*86400)].map(([start,value])=>({start,end:start+900,value})).sort((a,b)=>a.start-b.start);if(!points.some(p=>p.start<=now&&p.end>now))throw Error('current_price_missing');return {area,points,source:'ENTSO-E'}}catch{try{if(!/^SE[1-4]$/.test(area))throw Error('no_backup_for_area');const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now*1000));const rows=await liveRead('https://www.elprisetjustnu.se/api/v1/prices/'+day.slice(0,4)+'/'+day.slice(5)+'_'+area+'.json');return {area,points:normalizeBackupPrices(rows),source:'Elpriset just nu · ENTSO-E',fallback:true}}catch{return {area,points:[],error:'price_unavailable'}}}});
  return {fetchedAt,windowEnd:today+2*86400,areas,source:'ENTSO-E A44 · reservkälla Elpriset just nu. Dagen före-pris i EUR/MWh, utan skatter och avgifter'};
 }
 if(kind==='flows'&&area!=='all'&&!/^SE[1-4]$/.test(area))return fetchRegionalFlows(area,env,{now,from,to,fetchedAt});
 if(kind==='flows'){
  const url=new URL('https://data.svk.se/sv/api/3/action/datastore_search');url.searchParams.set('resource_id','4aa94b88-9f42-4f0a-a6a8-8e47aadc782a');url.searchParams.set('limit','100');url.searchParams.set('sort','start_time_utc desc');
  const d=await liveRead(url);if(!d.success||!Array.isArray(d.result?.records))throw Error('flows_unavailable');const normalized=normalizeLiveFlows(d.result.records,now);return {fetchedAt,area,...(area==='all'?normalized:selectSwedishFlows(normalized,area)),source:'Svenska kraftnät · uppmätta fysiska flöden per marknadstidsenhet'};
 }
 if(kind==='operators'){
  const results=await Promise.allSettled([operatorReader(OPERATOR_PAGE,'html').then(parseVattenfallProduction),liveRead('https://okg.se/.netlify/functions/getReactorOutput').then(d=>[parseOkgProduction(d)])]);
  return {fetchedAt,units:results.flatMap(r=>r.status==='fulfilled'?r.value:[]),errors:results.flatMap((r,i)=>r.status==='rejected'?[i?'OKG':'Vattenfall']:[]),source:'Vattenfall och OKG · operatörernas effektvisare, MW. Nettoberäkning är inte verifierad.'};
 }
 if(kind==='frequency')return {fetchedAt,...normalizeLiveFrequency(await liveRead('https://driftsdata.statnett.no/restapi/Frequency/ByMinute?From='+liveDate(now)),now),source:'Statnett · nordisk nätfrekvens, minutvärden'};
 if(kind==='outages'){
  const records=new Map();let stop,complete=false,pages=0;
  while(pages++<8){
   const url=new URL('https://ummapi.nordpoolgroup.com/messages');for(const a of ['SE1','SE2','SE3','SE4'])url.searchParams.append('areas',LIVE_ZONES[a]);url.searchParams.set('messageTypes','1');url.searchParams.set('includeOutdated','true');url.searchParams.set('limit','1000');url.searchParams.set('publicationStartDate',new Date(Math.min(now-2*86400,Date.parse(baseline)/1000-86400)*1000).toISOString());if(stop)url.searchParams.set('publicationStopDate',stop);
   const d=await liveRead(url);if(!Array.isArray(d.items))throw Error('outages_unavailable');const before=records.size;for(const m of d.items)records.set(m.messageId+'|'+m.version,m);
   if(d.items.length<1000){complete=true;break}if(before===records.size)break;stop=d.items.at(-1).publicationDate;
  }
  return {fetchedAt,items:[...records.values()],complete,source:'Nord Pool UMM · rapporterad otillgänglighet och återstartsprognoser'};
 }
 throw Error('unknown_live_part');
}
export function livePartScore(kind,d,now){
 if(kind==='solar')return d?.areas?.find(a=>a.area==='all')?.rows?.findLast(r=>r.mw!==null)?.end||0;
 if(kind==='system')return d?.rows?.findLast(r=>r.total!==null&&r.load!==null)?.end||0;
 if(kind==='prices')return d?.areas?.filter(a=>a.points.some(p=>p.start<=now&&p.end>now)).length||0;
 if(kind==='flows')return d?.complete?d.time:0;
 if(kind==='operators')return operatorCoverage(d,now);
 return 0;
}
export async function liveEndpoint(kind,env,request,ctx,baseline,initial={}){
 const ttls={solar:1800,system:300,prices:900,flows:900,frequency:60,outages:300,operators:60};if(!ttls[kind])return Response.json({error:'unknown_live_part'},{status:404});
 const area=new URL(request.url).searchParams.get('area')||'all';if(area!=='all'&&!Object.hasOwn(LIVE_ZONES,area))return Response.json({error:'unknown_area'},{status:400});
 const cacheId=kind+'|'+(['system','flows'].includes(kind)?area:'all'),now=Date.now()/1000,recentFailure=liveFailures.get(cacheId),headers={'Cache-Control':'no-store'};
 if(recentFailure&&now-recentFailure.at<(kind==='solar'?1800:60))return Response.json(recentFailure.body,{headers});
 const key=new Request(new URL('/internal-cache/live-v3/'+cacheId,request.url)),cache=globalThis.caches?.default;
 let old=liveMemory.get(cacheId)||(area==='all'?initial[kind]:null);if(cache){try{const r=await cache.match(key);if(r){const cached=await r.json();if(!old||cached.fetchedAt>old.fetchedAt)old=cached}}catch{}}
 // A cold isolate may only have the dated build seed. Read the collected data
 // before returning that seed; background refresh alone can leave every cold
 // request with an empty 24-hour chart.
 if(kind==='system'&&(!old||livePartScore('system',old,now)<now-7200)){
  const collected=await persistentLive('system',area,env);
  if(collected?.area===area&&livePartScore('system',collected,now)>livePartScore('system',old,now)){
   old={...collected,persisted:true};liveMemory.set(cacheId,old);
  }
 }
 // Prices in the build seed expire at midnight. A cold isolate must read the
 // collector's current prices before responding, rather than return that seed
 // while a background refresh may outlive the isolate or browser request.
 if(kind==='prices'&&(!old||now-old.fetchedAt>=ttls.prices||!livePartScore('prices',old,now))){
  const collected=await persistentLive('prices','all',env);
  if(collected&&livePartScore('prices',collected,now)>0&&(!old||livePartScore('prices',collected,now)>livePartScore('prices',old,now)||livePartScore('prices',collected,now)===livePartScore('prices',old,now)&&collected.fetchedAt>old.fetchedAt)){
   old={...collected,persisted:true};liveMemory.set(cacheId,old);
  }
 }
 if(kind==='operators'&&(!old||now-old.fetchedAt>=ttls.operators)){
  const collected=await persistentLive('operators','all',env);
  if(collected?.units?.some(u=>!old?.units?.some(p=>p.reactor===u.reactor)||Number.isFinite(u.time)&&u.time>(old?.units?.find(p=>p.reactor===u.reactor)?.time??-Infinity))){
   old={...mergeOperatorReadings(old,collected,{now}),fetchedAt:Math.max(old?.fetchedAt||0,collected.fetchedAt||0),persisted:true};liveMemory.set(cacheId,old);
  }
 }
 if(old&&now-old.fetchedAt<ttls[kind]&&(kind!=='prices'||old.windowEnd>=Math.floor(now/86400)*86400+2*86400))return Response.json({...old,checkedAt:now},{headers});
 const fail=e=>{const body=old?{...old,checkedAt:now,refreshError:'source_unavailable'}:{fetchedAt:null,checkedAt:now,status:'unavailable',error:['entsoe_not_configured','frequency_timeline_unverified','source_access_denied','source_rate_limit'].includes(e.message)?e.message:'source_unavailable'};liveFailures.set(cacheId,{at:now,body});return body};
 if(!livePending.has(cacheId))livePending.set(cacheId,fetchLivePart(kind,env,{baseline,area}).then(async d=>{
  if(kind==='operators')d=mergeOperatorReadings(old,d,{now});
  if(kind!=='operators'&&old&&livePartScore(kind,old,now)>livePartScore(kind,d,now)){const body={...old,refreshError:'partial_source_response'};liveFailures.set(cacheId,{at:now,body});return body}
  liveMemory.set(cacheId,d);if(cache&&typeof ctx?.waitUntil==='function')ctx.waitUntil(cache.put(key,Response.json(d,{headers:{'Cache-Control':'max-age=86400'}})));return d;
 }).catch(fail).finally(()=>livePending.delete(cacheId)));
 const pending=livePending.get(cacheId);
 if(old&&typeof ctx?.waitUntil==='function'&&(kind!=='system'||livePartScore('system',old,now)>now-24*3600)&&(kind!=='prices'||livePartScore('prices',old,now)>0)){ctx.waitUntil(pending);return Response.json({...old,checkedAt:now,refreshing:true},{headers})}
 return Response.json({...await pending,checkedAt:now},{headers});
}
