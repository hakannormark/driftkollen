import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeEvents,productionSelection,productionExport,dayHours} from '../web/analytics.mjs';

const data=JSON.parse(fs.readFileSync(new URL('../data/snapshot.json',import.meta.url)));
data.unitProduction=JSON.parse(fs.readFileSync(new URL('../data/unit-production.json',import.meta.url)));
const {meta,units}=data.unitProduction,events=makeEvents(data);
assert.equal(meta.domain,'10YSE-1--------K');
assert.equal(meta.documentType,'A73');
assert.equal(meta.requestedFromUTC,'2015-01-01');
assert(meta.requestDays.data>4000);
assert.equal(meta.requestDays.failed||0,0,'All failed requests must be resolved before publishing this full import');
assert.equal(meta.requestDays.rejected||0,0);
assert.equal(new Set(units.map(u=>u.id)).size,units.length);
assert(units.some(u=>u.fuel===12)&&units.some(u=>u.fuel!==12&&u.fuel!==14));
const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'});
let records=0;
for(const unit of units){
 assert(unit.expectedGenerators>=1);
 let previous=0;
 for(const [stamp,mwh,hours,count] of unit.days){
  assert(stamp>previous);previous=stamp;
  assert(Number.isFinite(mwh)&&Number.isFinite(hours));
  assert(hours>0&&hours<=dayHours(date.format(new Date(stamp*1000)))+.0001);
  assert(count>0&&count<=Object.keys(unit.generators).length);
  records++;
 }
}
const current=[['Forsmark 1',2],['Forsmark 2',2],['Forsmark 3',1],['Oskarshamn 3',1],['Ringhals 3',2],['Ringhals 4',2]];
const f={fuel:'nuclear',from:Date.parse('2025-12-31T23:00Z')/1000,to:Date.parse('2026-12-31T23:00Z')/1000};
for(const [name,expected] of current){
 const event=events.find(e=>e.name===name);assert(event);
 const selection=productionSelection(data,events,{...f,unit:event.unit});
 assert.equal(selection.measured.expectedGenerators,expected,`${name}: physical generator count`);
 assert(selection.rows.length>250,`${name}: measured coverage`);
 assert(selection.rows.every(r=>r.complete));
 const csv=productionExport(data,events,{...f,unit:event.unit});
 assert.equal(csv.kind,'entsoe');assert.equal(csv.rows.length,selection.rows.length+1);
 assert(csv.rows.slice(1).every(r=>r[1]===name));
}
// Independent aggregate source: catches doubled turbines and MW/MWh conversion errors.
let total=0;
for(const [name] of current){
 const unit=events.find(e=>e.name===name).unit;
 total+=productionSelection(data,events,{fuel:'nuclear',unit,from:Date.parse('2024-12-31T23:00Z')/1000,to:Date.parse('2025-12-31T23:00Z')/1000}).rows.reduce((sum,r)=>sum+r.mwh,0);
}
const national=data.production.filter(p=>p.date.startsWith('2025')).reduce((sum,p)=>sum+p.nuclear,0);
assert(Math.abs(total/national-1)<.05,'2025 reactor sum is within 5% of independently measured national nuclear generation');
console.log(`✓ ENTSO-E: ${units.length} anläggningar, ${records} dygnsrader, sex reaktorers täckning, CSV och oberoende kontroll av 2025 års energisumma.`);
