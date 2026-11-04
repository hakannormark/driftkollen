import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeEvents,productionByFuel,productionSelection,fuelKey} from '../web/analytics.mjs';

const data=JSON.parse(fs.readFileSync(new URL('../data/snapshot.json',import.meta.url)));
data.unitProduction=JSON.parse(fs.readFileSync(new URL('../data/unit-production.json',import.meta.url)));
const events=makeEvents(data),f={fuel:'nuclear',unit:'',from:Date.parse('2025-12-31T23:00Z')/1000,to:Date.parse('2026-10-28T23:00Z')/1000};
assert.equal(fuelKey(15),'thermal','Nord Pool OtherRenewable must not enter the solar category');
assert.equal(fuelKey(16),'solar','Solar retains its own source code');
const heleneholm=events.filter(e=>e.unit==='46WPU0000000109N');
assert(heleneholm.length>0);assert(heleneholm.every(e=>e.fuel==='thermal'),'Heleneholmsverket is CHP, including its OtherRenewable reports');
for(const [fuel,count] of [['nuclear',10],['hydro',14],['thermal',9]]){
 const rows=productionByFuel(data,events,f,fuel);
 assert.equal(rows.length,count);
 assert(rows.every(r=>fuelKey(data.unitProduction.units.find(u=>u.id===r.id).fuel)===fuel));
 assert(rows.some(r=>r.mwh!==null));
 for(let i=1;i<rows.length;i++)assert((rows[i-1].mwh??-Infinity)>=(rows[i].mwh??-Infinity));
 for(const row of rows){
  const detail=productionSelection(data,events,{...f,unit:row.id,fuel});
  assert.equal(row.mwh,detail.rows.length?detail.rows.reduce((s,r)=>s+r.mwh,0):null);
  assert.equal(row.days,detail.rows.length);
 }
 const earlier=productionByFuel(data,events,{...f,from:Date.parse('2024-12-31T23:00Z')/1000,to:Date.parse('2025-01-31T23:00Z')/1000},fuel);
 assert(earlier.some(r=>r.mwh!==rows.find(a=>a.id===r.id).mwh),'Period changes must recalculate production');
}
for(const fuel of ['wind','solar'])assert.deepEqual(productionByFuel(data,events,f,fuel),[]);
const stamp=Date.parse('2026-01-01T23:00Z')/1000;
const fixture={unitProduction:{units:[
 {id:'zero',name:'Nollproduktion',fuel:12,expectedGenerators:1,days:[[stamp,0,24,1]]},
 {id:'gap',name:'Datagap',fuel:12,expectedGenerators:1,days:[[stamp,100,23,1]]},
 {id:'power',name:'Produktion',fuel:12,expectedGenerators:1,days:[[stamp,2400,24,1]]},
 {id:'nuclear',name:'Reaktor',fuel:14,expectedGenerators:1,days:[[stamp,24000,24,1]]}
]}};
const rows=productionByFuel(fixture,[],{from:stamp,to:stamp+86400},'hydro');
assert.deepEqual(rows.map(r=>r.id),['power','zero','gap']);
assert.equal(rows[0].meanMW,100);
assert.equal(rows[1].mwh,0);
assert.equal(rows[1].hours/rows[1].periodHours,1);
assert.equal(rows[2].mwh,null);
assert.equal(rows[2].meanMW,null);
assert.equal(rows[2].days,0);
assert(productionByFuel(data,events,{from:0,to:1},'hydro').every(r=>r.mwh===null));
console.log('✓ Kraftslagens anläggningstabeller: korrekt kraftslag, period, sortering, matchande detaljvärden samt nollvärden och datagap.');
