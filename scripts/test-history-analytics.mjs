import assert from 'node:assert/strict';
import {compileHistory,selectedSeries,episodes,pearson,peakHours,renderHourlyAnalysis,historicalMap,focusPeriod,hourProductionChart,analysisTabs} from '../web/history-analytics.mjs';
import {reactorResults,lossDominance,forecastCalendar} from '../web/reactor-results.mjs';
import {HistoryController,expectedHistoryMonths} from '../web/history-controller.mjs';
import fs from 'node:fs';
import {observedRestart} from '../web/restart-observation.mjs';
import {LIVE_AREA_CONFIG,LIVE_CONNECTIONS} from '../web/live-zones.mjs';
const sourceConfig=JSON.parse(fs.readFileSync(new URL('../data/history-config.json',import.meta.url)));
assert.deepEqual(sourceConfig.connections,LIVE_CONNECTIONS,'History and live must use the same area connections');
for(const [key,value]of Object.entries(LIVE_AREA_CONFIG))assert.deepEqual(sourceConfig.areas[key],value,'History and live share exact area identity: '+key);
const start=Date.parse('2025-01-01T00:00Z')/1000;
const zone=(values,capacity={B14:100,B19:100,B18:100})=>({fuels:['B14','B19','B18'],capacity,rows:values.map((v,i)=>[start+i*3600,1000-i*10,50-i*20,...v])});
const month={format:1,month:'2025-01',from:start,to:start+5*3600,areas:{all:zone([[100,10,null],[90,0,null],[null,0,null],[0,10,null],[100,100,null]]),DK1:zone([[null,10,20],[null,20,20],[null,30,20],[null,40,20],[null,50,20]]),DK2:zone([[null,5,20],[null,5,20],[null,null,20],[null,5,20],[null,5,20]]),SE3:zone([[100,10,null],[90,0,null],[null,0,null],[0,10,null],[100,100,null]])},units:{plant:{name:'Plant',rows:[[start,0],[start+3600,100]]}},flows:{'SE3|DK1':[[start,50]]},checks:{}};
const history=compileHistory([month]),f={from:start,to:start+18000,now:start+18000,fuel:'nuclear',unit:''};
assert.equal(expectedHistoryMonths({from:start,to:Date.parse('2026-01-01T00:00Z')/1000,now:Date.parse('2026-11-04T00:00Z')/1000}),12,'An exclusive UTC year-end does not require an extra month');
assert.equal(expectedHistoryMonths({from:Date.parse('2024-12-31T23:00Z')/1000,to:Date.parse('2025-12-31T23:00Z')/1000,now:Date.parse('2026-11-04T00:00Z')/1000}),13,'A Swedish calendar year overlaps thirteen UTC archive files');
assert.equal(history.areas.DK[0].values.B18,40);assert.equal(history.areas.DK[2].values.B19,null,'Missing zone cannot become a national total');
assert.equal(selectedSeries(history,f)[2].value,null);assert.equal(selectedSeries(history,{...f,unit:'plant',referenceMW:100})[0].value,0);
const rows=[0,1,3,4].map((h,i)=>({start:start+h*3600,end:start+(h+1)*3600,value:0,reference:100}));assert.deepEqual(episodes(rows,.2).map(e=>e.hours),[2,2],'Missing hours split low-output episodes');assert.equal(episodes(rows,.2,{basis:'peak'}).length,0,'Zero observed peak cannot define a ratio');
assert.equal(pearson([[1,1],[2,2],[3,3]]),1);assert.equal(pearson([[1,3],[2,2],[3,1]]),-1);assert.equal(pearson([[1,1],[1,2],[1,3]]),null);
assert.equal(peakHours(history.areas.all,'one')[0].start,start);
const hourOptions={from:start,to:start+3600,area:'all'},hour=focusPeriod(history,{},[],f,hourOptions);
assert(hour.includes('hour-production-chart'),'An exact hour gets a visible production bar chart, not a one-point line');
assert(hour.includes('data-fuel="B14"'));assert(hour.includes('data-fuel="B19"'),'The hourly mix provides the other fuels as context for the selected nuclear series');
assert(hour.includes('data-fuel="B18"'));assert(hour.includes('Saknas'),'Unavailable offshore observations remain unknown');
assert(hour.includes('100 MW'));assert(hour.includes('10 MW'));assert(!hour.includes('analysis-time-chart'));
assert(focusPeriod(history,{},[],f,{...hourOptions,to:start+7200}).includes('analysis-time-chart'),'Multi-hour period review keeps its time series');
const zeroHour=hourProductionChart(history,f,{...hourOptions,from:start+3600,to:start+7200});assert(zeroHour.includes('0 MW'),'A measured zero is visibly labelled');
assert(hourProductionChart(history,f,{...hourOptions,area:'SE1'}).includes('Produktionsdata saknas'),'A missing regional hour never substitutes the national mix');
const plantHour=hourProductionChart(history,{...f,unit:'plant'},hourOptions);assert(plantHour.includes('Plant'));assert(plantHour.includes('0 MW'));assert(!plantHour.includes('data-fuel="B19"'),'A plant selection uses its measured generation');
const laterHour=hourProductionChart(history,f,{...hourOptions,from:start+10*3600,to:start+11*3600});assert(laterHour.includes('Ingen annan timme används som ersättning'));
const negative=structuredClone(history);negative.areas.all[0].values.B10=-25;const negativeChart=hourProductionChart(negative,f,hourOptions);assert.match(negativeChart,/[−-]25 MW/);assert(!negativeChart.includes('width="-'));assert(!negativeChart.includes('NaN'));
assert(analysisTabs('peak').includes('production-view-tabs'));assert(analysisTabs('peak').includes('class="active" aria-pressed="true">När behövs elen?'));
const dkPeak=renderHourlyAnalysis(history,{...f,fuel:'wind'},{view:'peak',area:'DK',peak:'one'}),sePeak=renderHourlyAnalysis(history,{...f,fuel:'wind'},{view:'peak',area:'DK',peak:'one',peakBasis:'sweden'});
assert(dkPeak.includes('2 000'),'Default peak load follows the selected country');assert(sePeak.includes('1 000'),'Swedish peak demand remains an explicit comparison option');assert(dkPeak.includes('Produktion / last i Danmark'));assert(sePeak.includes('Produktion / last i Sverige'));
const noNuclear=renderHourlyAnalysis(history,{...f,fuel:'nuclear'},{view:'lows',area:'DK'});assert(noNuclear.includes('Produktionsdata saknas'));assert(noNuclear.includes('data-choose-fuel="wind"'));
const correlation=renderHourlyAnalysis(history,{...f,fuel:'B19'},{view:'correlation',area:'SE3',comparison:'DK',comparisonFuel:'B18'});assert(correlation.includes('X: SE3'));assert(correlation.includes('Y: Danmark'));assert(correlation.includes('Båda låga'));assert(correlation.includes('Varje prick är en'));
const missingOffshore=structuredClone(month);for(const a of Object.values(missingOffshore.areas)){a.fuels.pop();for(const r of a.rows)r.pop();}
const peakWithoutOffshore=renderHourlyAnalysis(compileHistory([missingOffshore]),{...f,fuel:'wind'},{view:'peak'});
assert(peakWithoutOffshore.includes('Havsvind<span class="sub">Ingen separat timserie i urvalet</span></td><td>—</td>'),'Unavailable offshore data must be visible as unknown, not omitted or zero');
for(const view of ['peak','lows','correlation','price']){const html=renderHourlyAnalysis(history,f,{view,comparison:'DK',comparisonFuel:'B18'});assert(!html.includes('NaN'));assert(!html.includes('undefined'));assert(html.includes('<table'));}
assert(historicalMap(history,{...f,area:'SE3'}).includes('Geografisk karta'));assert(historicalMap(history,{...f,area:'SE3'}).includes('EUR/MWh'));
const pendingLast=structuredClone(month);for(const r of pendingLast.areas.SE3.rows)r[5]=0;pendingLast.areas.SE3.rows.at(-1).fill(null,1);
const mapPending=historicalMap(compileHistory([pendingLast]),{...f,area:'SE3'});
assert.equal(mapPending.match(/id="history-time"[^>]*value="(\d+)"/)?.[1],'3','Default historic selection skips the newest incomplete reporting hour');
assert.equal(historicalMap(compileHistory([pendingLast]),{...f,area:'SE3',time:start+4*3600}).match(/id="history-time"[^>]*value="(\d+)"/)?.[1],'4','Explicit missing hour remains selectable');
const data=JSON.parse(fs.readFileSync(new URL('../data/snapshot.json',import.meta.url)));data.unitProduction=JSON.parse(fs.readFileSync(new URL('../data/unit-production.json',import.meta.url)));
assert(reactorResults(data,{year:2025}).includes('Reaktorernas resultat'));assert(!reactorResults(data,{year:2025}).includes('NaN'));
// The controller must not refetch every render because now advances by milliseconds.
const oldFetch=globalThis.fetch;let calls=0,now=f.now;
globalThis.fetch=async input=>{calls++;return Response.json(String(input).includes('?month=')?month:{months:[{month:month.month,from:month.from,to:month.to,fetchedAt:'2026-01-01'}]});};
try{const c=new HistoryController({render(){},getFilters:()=>({...f,area:'all',to:now,now}),getData:()=>data,getEvents:()=>[],showEvent(){},setArea(){}});c.state.view='peak';await c.ensure();const before=calls;now+=.1;await c.ensure();assert.equal(calls,before,'Sub-hour clock changes do not create a fetch/render loop');c.state.view='lows';await c.ensure();assert.equal(calls,before,'Analysis modes share the same downloaded archive');}finally{globalThis.fetch=oldFetch;}
let monthlyReads=0;globalThis.fetch=async input=>String(input).includes('?month=')?(monthlyReads++,Response.json(month,{headers:{'X-Drift-Stale':monthlyReads===1?'1':'0'}})):Response.json({months:[{month:month.month,from:month.from,to:month.to,fetchedAt:'2026-01-01'}]});
try{const c=new HistoryController({render(){},getFilters:()=>({...f,area:'all'}),getData:()=>data,getEvents:()=>[],showEvent(){},setArea(){}});await c.eventData({start,end:start+18000,unit:'plant'});assert.equal(c.cache.get(month.month).fetchedAt,'','An event dialog cannot mark a propagation fallback as the current archive');c.state.view='peak';await c.ensure();assert.equal(monthlyReads,2,'The next analysis retries the current archive after an event-dialog fallback');}finally{globalThis.fetch=oldFetch;}
let dragRenders=0;const dragTimes=Array.from({length:10},(_,i)=>start+i*3600),slider={value:'0',dataset:{times:dragTimes.join(',')}},timeLabel={textContent:''},root={querySelectorAll(){return []},querySelector(id){return id==='#history-time'?slider:id==='#history-time-label'?timeLabel:null}};
const dragController=new HistoryController({render(){dragRenders++},getFilters:()=>f,getData:()=>data,getEvents:()=>[],showEvent(){},setArea(){}});dragController.state.liveHistory=true;dragController.bind(root);
for(let i=1;i<10;i++){slider.value=String(i);slider.oninput({target:slider});}assert.equal(dragRenders,0,'Dragging the native time slider does not rebuild the map or replace the input');assert(timeLabel.textContent.includes('10:00'));slider.onchange({target:slider});assert.equal(dragRenders,1,'Releasing the slider commits one map update');assert.equal(dragController.state.time,dragTimes[9]);
console.log('Hourly analytics: strict joins, missing/zero, episodes, correlation, Swedish peak selection, all views, map, matrix and stable shared controller passed.');

const event={last:{mw:100}},observations=[0,0,20,20,20,95,95,95].map((mw,i)=>({start:start+i*3600,end:start+(i+1)*3600,mw}));assert.deepEqual(observedRestart(observations,event,100),{status:'observed',restart:start+7200,full:start+18000});assert.equal(observedRestart(observations.filter((_,i)=>i!==1),event,100).status,'insufficient');assert.equal(observedRestart(observations,{last:{mw:20}},100).status,'not_full_stop');
