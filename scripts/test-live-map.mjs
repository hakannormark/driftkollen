import assert from 'node:assert/strict';
import {liveMapModel,renderLiveMap} from '../web/live-map.mjs';
const now=10000,prices={fetchedAt:9900,areas:[{area:'SE1',points:[{start:9000,end:11000,value:-10}]},{area:'SE2',points:[{start:8000,end:9000,value:90},{start:9000,end:11000,value:0}]},{area:'SE3',points:[{start:9000,end:11000,value:40}]}]},flows={time:9000,complete:false,edges:[{from:'SE2',to:'SE1',mw:0},{from:'FI',to:'SE1',mw:100},{from:'SE3',to:'SE4',mw:200},{from:'bogus',to:'SE1',mw:300}]};
const m=liveMapModel(prices,flows,now);
assert.equal(m.areas[0].price,-10);assert.equal(m.areas[1].price,0);assert.equal(m.areas[3].price,null);assert.equal(m.edges.length,3);
assert.notEqual(m.areas[0].color,m.areas[2].color);
const html=renderLiveMap(prices,flows,{now,area:'SE1'});
assert(html.includes('FI → SE1'));assert(html.includes('SE2 → SE1'));assert(!html.includes('SE3 → SE4'));assert(html.includes('0 MW'));assert(html.includes('saknade')||html.includes('Saknade'));
assert(html.includes('Lambert konform'));assert.equal(m.areas.length,17);assert(html.includes('data-map-area="NO5"'));assert(html.includes('data-map-area="DK2"'));assert(html.includes('EUR/MWh'));
for(const h of [html,renderLiveMap(undefined,undefined,{now})]){assert(!h.includes('NaN'));assert(!h.includes('undefined'));assert(!h.includes('Infinity'));}
assert(renderLiveMap(prices,flows,{now:20000}).includes('äldre än 2 timmar'));
console.log('Live map: time-aligned prices, negative/zero/missing values, directed area selection and stale flow labels passed.');
