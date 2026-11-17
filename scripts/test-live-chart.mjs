import assert from 'node:assert/strict';
import {loadChanges,liveSystemSelection,renderLiveDashboard,renderHistoricalSystem,renderLiveMix} from '../web/live-dashboard.mjs';
const now=Date.parse('2026-11-03T14:45Z')/1000;
const rows=[2705,800,804].map((load,i)=>({start:now-3*3600-(3-i)*900,end:now-3*3600-(2-i)*900,values:[700],total:700,load}));
const changes=loadChanges(rows);assert.equal(changes.length,1);assert.equal(changes[0].previous,2705);assert.equal(changes[0].value,800);assert(Math.abs(changes[0].percent+70.4251386)<.0001);
assert.equal(rows[1].load,800,'A warning never corrects or deletes the raw source value');
assert.equal(loadChanges(rows.map((r,i)=>({...r,load:2000+i*10}))).length,0);
assert.equal(loadChanges([{...rows[0],load:null},rows[1]]).length,0,'Gaps do not imply a jump');
assert.equal(loadChanges([rows[0],{...rows[1],start:rows[1].start+900}]).length,0,'Only adjacent periods are compared');
assert.equal(loadChanges([{...rows[0],load:1000},{...rows[1],load:0}])[0].value,0,'A reported zero remains visible');
const recent=Array.from({length:8},(_,i)=>({start:now-(8-i)*900,end:now-(7-i)*900,values:[900],total:900,load:1100}));
const system={area:'SE4',fetchedAt:now,rows:[...rows,...recent],fuels:[{code:'B12',name:'Vattenkraft'}]};
let selected=liveSystemSelection(system,{now,hours:24,selectedTime:rows[0].start});assert.equal(selected.row,rows[0]);assert(selected.pinned);assert.equal(selected.common.length,3);
const html=renderLiveDashboard({system},{reactors:[]},[],{mapArea:'SE4',now,selectedTime:rows[0].start});
for(const row of rows)assert(html.includes(`data-live-interval="${row.start}"`));assert(!html.includes('reported-load-path'),'Live production graph does not draw uncertain consumption');assert(!html.includes('Kraftig förändring i rapporterad förbrukning'));assert(!html.includes('NaN'));assert(!html.includes('undefined'));
const gapRows=[rows[0],{...rows[1],total:null},rows[2]];
const gapHtml=renderLiveDashboard({system:{...system,rows:[...gapRows,...recent]}},{reactors:[]},[],{mapArea:'SE4',now});assert(!gapHtml.includes(`data-live-interval="${rows[1].start}"`),'Chart can only select the same complete observations as the slider');
console.log('System chart: source values retained, clear anomaly flags, gap handling, clickable intervals and matching slider selection passed.');

// Swedish A65 tails can temporarily resemble generation before exchange data
// arrives. Retain the source, but quarantine it consistently in the live UI.
const unstable={area:'SE4',fetchedAt:now,fuels:[{code:'B12',name:'Vattenkraft'}],rows:Array.from({length:32},(_,i)=>({start:now-(32-i)*900,end:now-(31-i)*900,values:[i<24?700:900],total:i<24?700:900,load:i<28?2800:1069}))};
const original=JSON.stringify(unstable),safe=liveSystemSelection(unstable,{now,hours:24});
assert.equal(safe.deferred.length,8);assert.equal(safe.row.end,now,'Production selection reaches the newest published quarter');
assert.equal(safe.row.load,null);assert.equal(safe.rows.at(-1).load,null);assert.equal(safe.rows.at(-1).total,900,'Latest production stays visible');
assert.equal(safe.changes.length,0,'The unstable tail no longer draws the apparent consumption collapse');
assert.deepEqual(liveSystemSelection(unstable,{now:now+4*3600,hours:24}).deferred,safe.deferred,'An old cached tail does not become trustworthy just because the clock advances');
assert.equal(JSON.stringify(unstable),original,'Source values and timestamps are immutable');
const safeHtml=renderLiveDashboard({system:unstable},{reactors:[]},[],{mapArea:'SE4',now});
assert(!safeHtml.includes('Fördröjd förbrukningskurva'));assert(!safeHtml.includes('reported-load-path'));assert(safeHtml.includes('Visa preliminära förbrukningsvärden'));assert(safeHtml.includes('1 069 MW'),'Source values remain inspectable in the disclosure');
assert(!safeHtml.includes('Kraftig förändring i rapporterad förbrukning'));
assert.match(safeHtml.split('Rapporterad förbrukning · SE4')[1],/metric-value">2 800/);
assert.match(safeHtml.split('Rapporterad produktion · SE4')[1],/metric-value">900/);
assert(safeHtml.includes(`data-live-interval="${unstable.rows.at(-1).start}"`),'Latest production is selectable despite the withheld load');
assert(safeHtml.includes(`data-live-interval="${safe.row.start}"`),'Graph and slider offer the same eligible common intervals');
for(const area of ['all','SE1','SE2','SE3','SE4'])assert.equal(liveSystemSelection({...unstable,area},{now,hours:24}).deferred.length,8);
assert.equal(liveSystemSelection({...unstable,area:'NO1'},{now,hours:24}).deferred.length,0,'This observed Swedish issue does not impose an unverified policy on other countries');
const short={...unstable,rows:unstable.rows.slice(-4)},shortHtml=renderLiveDashboard({system:short},{reactors:[]},[],{mapArea:'SE4',now});
assert.equal(liveSystemSelection(short,{now,hours:24}).row.end,now);assert(shortHtml.includes('Förbrukning saknas för intervallet'));assert(!shortHtml.includes('data-solar-total='));
const loadOnly={...short,rows:short.rows.map(r=>({...r,total:null,values:[null]}))},loadOnlyHtml=renderLiveDashboard({system:loadOnly},{reactors:[]},[],{mapArea:'SE4',now});assert(loadOnlyHtml.includes('Produktionsvärden saknas för perioden.'));assert(loadOnlyHtml.includes('Visa preliminära förbrukningsvärden'),'The raw disclosure remains available when generation also failed');
const zero=structuredClone(unstable);zero.rows[23].load=0;assert.equal(liveSystemSelection(zero,{now,hours:24,selectedTime:zero.rows[23].start}).row.load,0,'A genuine eligible zero is not hidden');
console.log('Swedish live load: two reported hours deferred, frozen cache boundary, untouched raw values, fresh production, consistent graph/card/slider, and explicit raw disclosure passed.');

// A production-only response is usable independently of A65. Null generation is
// a gap, a real zero is selectable, and selected periods never leak nearby load.
const productionOnly={...unstable,rows:unstable.rows.map(r=>({...r,load:null}))};
let latest=liveSystemSelection(productionOnly,{now,hours:24});
assert.equal(latest.row.end,now);assert.equal(latest.common.length,0);assert.equal(latest.available.length,32);
let productionHtml=renderLiveDashboard({system:productionOnly},{reactors:[]},[],{mapArea:'SE4',now});
assert(productionHtml.includes('max="31" step="1" value="31"'));
assert(productionHtml.includes('id="live-production-mix"'));assert(productionHtml.includes('Fördelning mellan kraftslag'));
assert(productionHtml.indexOf('id="live-production-mix"')<productionHtml.indexOf('Källa: ENTSO-E A75/A65'));
assert(!productionHtml.includes('reported-load-path'));assert(!productionHtml.includes('NaN'));
const chosen=productionOnly.rows[30],pinned=liveSystemSelection(productionOnly,{now,hours:24,selectedTime:chosen.start});
assert(pinned.pinned);assert.equal(pinned.row.start,chosen.start);assert.equal(pinned.row.load,null);
const zeroGeneration={...productionOnly,rows:productionOnly.rows.map((r,i)=>i===31?{...r,values:[0],total:0}:r)};
assert.equal(liveSystemSelection(zeroGeneration,{now,hours:24}).row.total,0);
assert(!renderLiveMix(zeroGeneration,liveSystemSelection(zeroGeneration,{now,hours:24}),null,{area:'SE4'}).includes('NaN'));
const unavailableGeneration={...productionOnly,rows:productionOnly.rows.map((r,i)=>i===31?{...r,values:[null],total:null}:r)};
assert.equal(liveSystemSelection(unavailableGeneration,{now,hours:24}).row.start,chosen.start,'Missing newest production is never imputed');
const oldMix=renderLiveMix({...productionOnly,fuels:[{code:'B12',name:'Vattenkraft'},{code:'B19',name:'Vindkraft'}]}, {...pinned,row:{...chosen,values:[200,600],total:800}},null,{area:'SE4'});
assert(oldMix.indexOf('Vindkraft')<oldMix.indexOf('Vattenkraft'));assert(oldMix.includes('75,0 %'));assert(oldMix.includes('25,0 %'));
const historyHtml=renderHistoricalSystem(unstable,unstable.rows[10].start);assert(historyHtml.includes('reported-load-path'),'Historical consumption remains available');
console.log('Production scrubber: latest quarter without consumption, true zero, gaps, pinned mix, percentages and retained historical load passed.');
