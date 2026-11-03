import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeEvents,productionIn,productionSelection,productionExport} from '../web/analytics.mjs';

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
console.log('✓ Produktionsvyn och CSV skiljer anläggningar från riksdata; exakt reaktor, saknad data och återställt urval verifierade.');
