import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeEvents,productionIn,productionSelection,productionExport,measuredPlantRows} from '../web/analytics.mjs';

const data=JSON.parse(fs.readFileSync(new URL('../data/snapshot.json',import.meta.url),'utf8'));
const events=makeEvents(data),base={fuel:'nuclear',unit:'',from:Date.parse('2026-01-01')/1000,to:Date.parse('2027-01-01')/1000};
const national=productionSelection(data,events,base);
assert.deepEqual(national.rows,productionIn(data,base.from,base.to));
assert(national.rows.length>300);
assert(national.reactors.length>6);
for(const [unit,name] of [['46WPU0000000015W','FORSMARK-1'],['46WPU0000000016U','FORSMARK-2'],['46WPU00000000121','RINGHALS-3']]){
 const f={...base,unit},selection=productionSelection(data,events,f);
 assert.equal(selection.plant,true);
 assert.deepEqual(selection.rows,[],'National production must never be passed to a selected plant chart');
 assert.deepEqual(selection.reactors.map(r=>r.unitName),[name]);
 const csv=productionExport(data,events,f);
 assert.equal(csv.kind,'pris');assert.equal(csv.rows.length,2);
 assert.equal(csv.rows[1][0],selection.name);
 assert.equal(csv.rows[1][2],'Livstid');
 assert.equal(csv.rows[1][3],selection.reactors[0].lifetimeFactor.loadFactor);
 assert.deepEqual(productionSelection(data,events,{...f,from:0,to:1}).reactors,selection.reactors,'PRIS lifetime values do not vary by period');
}
const hydro=events.find(e=>e.fuel==='hydro');assert(hydro);
for(const unit of [hydro.unit,'unknown-unit']){
 const f={...base,fuel:'all',unit};
 assert.deepEqual(productionSelection(data,events,f).rows,[]);
 assert.deepEqual(productionSelection(data,events,f).reactors,[]);
 assert.equal(productionExport(data,events,f).rows.length,1,'No national export fallback for unsupported plants');
}
assert.deepEqual(productionSelection(data,events,{...base,fuel:'hydro'}).reactors,[]);
const restored=productionExport(data,events,base);
assert.equal(restored.kind,'produktion');assert.equal(restored.rows.length,national.rows.length+1);
assert(restored.rows.slice(1).every(row=>row.at(-1)==='Hela Sverige'));
const midnight=s=>Date.parse(s)/1000;
const fixture={...data,unitProduction:{meta:{generatedAt:'2026-11-03T00:00:00Z'},units:[
 {id:'46WPU0000000015W',name:'Forsmark 1',fuel:14,expectedGenerators:2,generators:{g1:'G1',g2:'G2'},days:[
  [midnight('2026-01-01T23:00Z'),24000,24,2],
  [midnight('2026-01-02T23:00Z'),0,24,2],
  [midnight('2026-01-03T23:00Z'),100,23,2],
  [midnight('2026-01-04T23:00Z'),100,24,1],
  [midnight('2026-03-28T23:00Z'),23000,23,2]]},
 {id:'46WPU0000000016U',name:'Forsmark 2',fuel:14,expectedGenerators:2,generators:{g3:'G3',g4:'G4'},days:[[midnight('2026-01-01T23:00Z'),15000,24,2]]}
]}};
const f1={...base,unit:'46WPU0000000015W'},measured=productionSelection(fixture,events,f1);
assert.equal(measured.rows.length,3,'Partial coverage and absent generators are excluded, measured zero remains');
assert.equal(measured.rows.reduce((s,r)=>s+r.mwh,0),47000);
assert.deepEqual(measured.rows.map(r=>r.date),['2026-01-02','2026-01-03','2026-03-29']);
assert.equal(measuredPlantRows(fixture.unitProduction.units[0],f1).length,5);
assert.equal(productionSelection(fixture,events,{...f1,unit:'46WPU0000000016U'}).rows[0].mwh,15000);
const actualExport=productionExport(fixture,events,f1);
assert.equal(actualExport.kind,'entsoe');assert.equal(actualExport.rows.length,4);
assert(actualExport.rows.slice(1).every(row=>row[1]==='Forsmark 1'));
assert.equal(productionSelection(fixture,events,{...f1,from:midnight('2013-01-01T00:00Z'),to:midnight('2014-01-01T00:00Z')}).rows.length,0);
console.log('✓ Produktionsvyn och CSV skiljer anläggningar från riksdata; exakt reaktor, saknad data och återställt urval verifierade.');
