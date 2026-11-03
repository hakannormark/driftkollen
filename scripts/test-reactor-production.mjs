import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildReactorProduction,renderReactorProduction,renderProductionPeriod} from '../web/reactor-production.mjs';
import {swedishMidnight} from '../web/reactor-year.mjs';
const day=(d,mwh,h=24,g=1)=>[swedishMidnight(d),mwh,h,g];
const now=Date.parse('2027-01-01T00:00:00Z')/1000;
const make=(days,extra={})=>({reactors:[{unitName:'FORSMARK-1',commercialDate:'1980-01-01',shutdownDate:null}],unitProduction:{meta:{requestedFromUTC:'2026-01-01',lastDate:'2026-12-31',generatedAt:'2027-01-01'},units:[{id:'f1',name:'Forsmark Block1',fuel:14,expectedGenerators:1,days,...extra}]}});
const build=d=>buildReactorProduction(d,{year:2026,mode:'months',now});
let model=build(make([day('2026-01-01',0),day('2026-01-02',-10),day('2026-01-03',100),day('2026-01-04',200,23),day('2026-01-05',300,24,0),day('2026-03-29',230,23),day('2026-10-25',250,25)]));
assert.equal(model.periods[0].total,90,'Only full days with all expected generators count, preserving measured zero and negative consumption');
assert.equal(model.periods[0].cells[0].days,3);assert.equal(model.periods[0].cells[0].expected,31);assert.equal(model.periods[0].partial,true);
assert.equal(model.periods[1].total,null,'No observations is not zero');assert.equal(model.periods[2].total,230,'23-hour Swedish DST day is complete');assert.equal(model.periods[9].total,250,'25-hour Swedish DST day is complete');
model=build(make([day('2026-01-01',0)]));assert.equal(model.periods[0].total,0);assert.equal(model.periods[0].hasData,true);
const closed=make([day('2026-01-01',20),day('2026-01-02',40)]);closed.reactors[0].shutdownDate='2026-01-02';model=build(closed);assert.equal(model.periods[0].cells[0].expected,2);assert.equal(model.periods[0].partial,false);assert.equal(model.periods[1].cells[0].expected,0);
const after=make([day('2026-01-01',20),day('2026-01-02',40),day('2026-02-01',-5)]);after.reactors[0].shutdownDate='2026-01-02';model=build(after);assert.equal(model.periods[1].total,-5,'Reported own consumption after permanent shutdown is included');assert.equal(model.periods[1].cells[0].expected,1);
const data=JSON.parse(fs.readFileSync(new URL('../data/snapshot.json',import.meta.url)));data.unitProduction=JSON.parse(fs.readFileSync(new URL('../data/unit-production.json',import.meta.url)));
const history=buildReactorProduction(data,{mode:'years',now});assert.equal(history.periods.length,12);assert.equal(history.reactors.length,10);assert(history.reactors.every(u=>u.reactor),'Every production unit matches PRIS lifecycle');
for(const period of history.periods){
 const monthly=buildReactorProduction(data,{mode:'months',year:+period.key,now});
 for(const cell of period.cells){const months=monthly.periods.map(p=>p.cells.find(c=>c.id===cell.id));assert(Math.abs(months.reduce((s,c)=>s+(c.mwh??0),0)-(cell.mwh??0))<.0001);assert.equal(months.reduce((s,c)=>s+c.days,0),cell.days);assert.equal(months.reduce((s,c)=>s+c.expected,0),cell.expected);}
 assert(Math.abs(period.cells.reduce((s,c)=>s+(c.mwh??0),0)-period.total)<.0001);
}
assert(history.periods.at(-1).partial,'2026 is not represented as a complete year');
const year2025=buildReactorProduction(data,{mode:'months',year:2025,now});assert.equal(year2025.reactors.length,6);for(const u of year2025.reactors)assert.equal(u.color,history.reactors.find(x=>x.id===u.id).color);
for(const m of [history,year2025,buildReactorProduction(data,{mode:'months',year:2014,now})]){const html=renderReactorProduction(m);assert(!html.includes('NaN'));assert(!html.includes('undefined'));assert(html.includes('reactor-production-mode'));assert(html.includes('mätdata saknas')); }
assert(renderProductionPeriod(history,0).includes('GWh'));assert(renderProductionPeriod(history,0).includes('Dygn saknas'));assert(!renderReactorProduction(history).includes('kapacitetsfaktor'));
console.log('Reaktorproduktion: kompletta dygn, noll, negativa värden, DST, avställningar, år/månadssummor, täckning och presentation godkända.');
