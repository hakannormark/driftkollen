import assert from 'node:assert/strict';
import {priceDayModel,priceMidnight,renderAreaPrices} from '../web/live-prices.mjs';
import {renderLiveDashboard} from '../web/live-dashboard.mjs';
const stamp=s=>Date.parse(s)/1000,now=stamp('2026-11-03T12:00Z'),from=priceMidnight('2026-11-03');
const points=Array.from({length:192},(_,i)=>({start:from+i*900,end:from+(i+1)*900,value:i<96?i===0?-40:0:100}));
const prices={fetchedAt:now,areas:[{area:'SE1',points},{area:'NO1',points:points.map(p=>({...p,value:p.value+50}))}]};
let days=priceDayModel(prices,'SE1',now);assert.equal(days[0].points.length,96);assert.equal(days[1].points.length,96);assert(days.every(d=>d.complete));assert.equal(days[0].min,-40);assert.equal(days[0].max,0);assert.equal(days[1].mean,100);assert.equal(priceDayModel(prices,'NO1',now)[1].mean,150);
assert.equal(priceDayModel(prices,'FI',now)[0].points.length,0,'Unknown area data is not copied from another area');
const partial={...prices,areas:[{area:'SE1',points:points.filter((p,i)=>i!==5&&i<96)}]};days=priceDayModel(partial,'SE1',now);assert.equal(days[0].complete,false);assert.equal(days[0].hours,23.75);assert.equal(days[1].points.length,0);
let html=renderAreaPrices(partial,'SE1',{now});assert(html.includes('Morgondagens priser visas när'));assert(html.includes('Del av dygnet'));assert(html.includes('medel endast över täckta intervall'));
for(const [date,hours] of [['2026-03-29',23],['2026-10-25',25]]){
 const start=priceMidnight(date),p=Array.from({length:hours*4},(_,i)=>({start:start+i*900,end:start+(i+1)*900,value:30}));
 const d=priceDayModel({areas:[{area:'SE1',points:p}]},'SE1',start+12*3600)[0];assert.equal(d.hours,hours);assert.equal(d.expected,hours);assert(d.complete);assert.equal(d.mean,30);
}
assert.equal(renderAreaPrices(prices,'all',{now}),'');
for(const h of [renderAreaPrices(prices,'SE1',{now}),renderAreaPrices(undefined,'SE1',{now}),html]){assert(!h.includes('undefined'));assert(!h.includes('NaN'));assert(!h.includes('Infinity'));}
const data={reactors:[]},parts={prices};html=renderLiveDashboard(parts,data,[],{now,mapArea:'SE1'});assert(html.includes('id="area-price-chart"'));assert(html.includes('Elpris · SE1'));assert(!renderLiveDashboard(parts,data,[],{now}).includes('id="area-price-chart"'));
console.log('Area prices: selected area, today/tomorrow, complete/partial/missing days, negative and zero prices, Swedish DST and actual dashboard rendering passed.');
