import assert from 'node:assert/strict';
import {estimateSolar,SOLAR_NODES,solarWeatherUrl} from '../worker/solar-model.mjs';
import {liveSolarSelection,renderLiveDashboard} from '../web/live-dashboard.mjs';
import {fetchLivePart,liveEndpoint} from '../worker/live-data.mjs';
const now=Math.floor(Date.now()/3600000)*3600,start=now-3600;
const weather=()=>SOLAR_NODES.map(n=>({latitude:n.lat,longitude:n.lon,utc_offset_seconds:0,hourly_units:{time:'unixtime',global_tilted_irradiance:'W/m²',temperature_2m:'°C'},hourly:{time:[now-3600,now,now+3600],global_tilted_irradiance:[0,800,400],temperature_2m:[10,10,10]}}));
const d=estimateSolar(weather(),{now}),by=(area,t)=>d.areas.find(a=>a.area===area).rows.find(r=>r.start===t);
assert.equal(d.areas.find(a=>a.area==='all').capacityMW,5542);
for(const area of ['all','SE1','SE2','SE3','SE4']){
 assert.equal(by(area,start-900).mw,0,'A valid dark hour is a real model zero');
 assert(by(area,start).mw>0);assert.equal(by(area,start).mw,by(area,start+2700).mw,'Preceding hour radiation is allocated to its four quarters');
 assert(by(area,now).mw<by(area,start).mw,'Radiation timestamp is an interval end, not a forward start');
 assert.equal(by(area,start-7200).mw,null,'Missing weather is not zero');
 const r=by(area,start),cap=d.areas.find(a=>a.area===area).capacityMW;
 assert(r.low<r.mw&&r.mw<r.high&&r.high<=cap);assert(r.mw<cap*.8,'Only self-consumption, not all PV generation, is added');
}
assert(Math.abs(by('all',start).mw-['SE1','SE2','SE3','SE4'].reduce((s,a)=>s+by(a,start).mw,0))<1e-9);
let missing=weather();missing[0].hourly.global_tilted_irradiance[1]=null;
const gap=estimateSolar(missing,{now});assert.equal(gap.areas[0].rows.find(r=>r.start===start).mw,null,'Incomplete Sweden is not extrapolated');assert(gap.areas.find(a=>a.area==='SE4').rows.find(r=>r.start===start).mw>0,'Other areas remain usable');
assert.throws(()=>estimateSolar(weather().slice(1),{now}));
const units=weather();units[0].hourly_units.global_tilted_irradiance='kW/m²';assert.throws(()=>estimateSolar(units,{now}));
const high=weather();high.forEach(d=>d.hourly.global_tilted_irradiance.fill(1500));const saturated=estimateSolar(high,{now});assert(saturated.areas[0].rows.find(r=>r.start===start).high<=5542);
const rows=[{start,end:start+900,load:2000,total:1000,values:[1000]},{start:start+900,end:start+1800,load:2100,total:1100,values:[1100]}];
assert.equal(liveSolarSelection(d,'NO1',rows).series,null,'No Swedish fallback for other countries');
assert.equal(liveSolarSelection(d,'SE4',[{start,end:start+1800}]).rows[0],null,'Whole interval must match');
const parts={solar:d,system:{area:'SE4',fetchedAt:now,rows,fuels:[{code:'B16',name:'Solkraft'}]}},data={reactors:[]};
const html=renderLiveDashboard(parts,data,[],{now,mapArea:'SE4',selectedTime:start});
assert(html.includes('solar-model-bar'));assert(html.includes('url(#solar-hatch)'));assert(html.includes(`data-solar-total="${2000+by('SE4',start).mw}"`));
assert(html.includes('Rapporterad förbrukning'));assert(html.includes('Scenariospannet'));assert(!html.includes('NaN'));
const later=renderLiveDashboard(parts,data,[],{now,mapArea:'SE4',selectedTime:start+900});assert(later.includes(`data-solar-total="${2100+by('SE4',start+900).mw}"`),'Card follows selected interval');
const other=renderLiveDashboard(parts,data,[],{now,mapArea:'NO1'});assert(!other.includes('data-solar-total='));assert(!other.includes('solar-model-bar'));
const unavailable=renderLiveDashboard({...parts,solar:null},data,[],{now,mapArea:'SE4'});assert(!unavailable.includes('data-solar-total='));assert(unavailable.includes('Saknad modell visas inte som noll'));
let calls=0;const original=globalThis.fetch;
globalThis.fetch=async input=>{calls++;const u=new URL(input);assert.equal(u.origin,'https://api.open-meteo.com');assert.equal(u.searchParams.get('latitude').split(',').length,SOLAR_NODES.length);assert(!u.searchParams.has('securityToken'));return Response.json(weather());};
try{
 const solar=await fetchLivePart('solar',{}, {now});assert(solar.areas.length===5);assert.equal(calls,1);
 await liveEndpoint('solar',{},new Request('https://local/api/live/solar'),null,'',{});
 await liveEndpoint('solar',{},new Request('https://local/api/live/solar?area=SE4'),null,'',{});
 assert.equal(calls,2,'All regions share one cached weather request');
 assert.equal((await liveEndpoint('solar',{},new Request('https://local/api/live/solar?area=INVALID'),null,'',{})).status,400);
}finally{globalThis.fetch=original;}
assert.equal(solarWeatherUrl().searchParams.get('timezone'),'GMT');
console.log('Solar: physics bounds, self-use only, previous-hour timing, national sums, missing weather, strict area/interval joins, chart/card and shared weather cache passed.');
