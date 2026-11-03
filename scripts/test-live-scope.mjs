import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LIVE_AREA_CONFIG} from '../web/live-zones.mjs';
import {liveAreaSelection,renderLiveDashboard} from '../web/live-dashboard.mjs';
import {regionalFlowSnapshot,selectSwedishFlows,liveEndpoint,dayAheadPriceIntervals,parseLiveXml} from '../worker/live-data.mjs';
import {mapGeography} from '../web/map-geography.mjs';
assert(mapGeography.zones.NO4.label[1]<mapGeography.zones.SE4.label[1],'North is up');assert(mapGeography.zones.DELU.label[0]<mapGeography.zones.PL.label[0],'West is left');
const now=Date.parse('2026-11-03T12:00Z')/1000;
const row={start:now-900,end:now,values:[111],total:111,load:222};
const data={reactors:[{unitName:'F1',statusCode:'1O'}]},events=[{area:'SE1',id:'north'},{area:'SE3',id:'south'}];
const parts={system:{area:'all',fuels:[{code:'B12',name:'Vattenkraft'}],rows:[{...row,total:99999}],fetchedAt:now},flows:{area:'all',edges:[],netExport:99999}};
let c=liveAreaSelection(parts,data,events,'NO1');assert.equal(c.system,null);assert.equal(c.flows,null);assert.equal(c.events.length,0);assert.equal(c.data.reactors.length,0);
assert.equal(liveAreaSelection(parts,data,events,'SE1').events[0].id,'north');assert.equal(liveAreaSelection(parts,data,events,'SE3').data.reactors.length,1);
for(const area of Object.keys(LIVE_AREA_CONFIG)){
 const scoped={...parts,system:{...parts.system,area,rows:[row]},flows:{area,edges:[],netExport:0}};
 c=liveAreaSelection(scoped,data,[],area);assert.equal(c.system.rows[0].total,111);assert.equal(c.flows.netExport,0);
 const html=renderLiveDashboard(scoped,{reactors:[]},[],{now,mapArea:area});assert(html.includes('Rapporterad produktion · '+area));assert(!html.includes('99 999'));assert(!html.includes('undefined'));assert(!html.includes('NaN'));
}
const map=(values)=>new Map(values),t=now-900;
let flow=regionalFlowSnapshot([{from:'NO1',to:'NO2',forward:map([[t,120]]),reverse:map([[t,20]])},{from:'NO1',to:'NO3',forward:map([[t,0]]),reverse:map([[t,40]])},{from:'NO1',to:'NO5',forward:map([[t,10]]),reverse:map([[t,0]])},{from:'SE3',to:'NO1',forward:map([[t,20]]),reverse:map([[t,0]])}],{area:'NO1',from:t-900,to:now,now});
assert.equal(flow.complete,true);assert.equal(flow.netExport,50);assert.equal(flow.scopeLimited,true);assert(flow.edges.some(e=>e.from==='NO3'&&e.to==='NO1'&&e.mw===40));
flow=regionalFlowSnapshot([{from:'NO1',to:'NO2',forward:map([[t,120]]),reverse:map([[t-900,0]])}],{area:'NO1',from:t-900,to:now,now});assert.equal(flow.time,null);assert.equal(flow.netExport,null);
assert.equal(selectSwedishFlows({edges:[{from:'SE1',to:'SE2',mw:100}],time:t},'SE1').netExport,null,'Missing Swedish connections cannot become a complete net figure');
const realFetch=globalThis.fetch,realNow=Date.now;let calls=0,domains=[];
Date.now=()=>now*1000;
globalThis.fetch=async(url)=>{calls++;const u=new URL(url);domains.push(u.searchParams.get('in_Domain')||u.searchParams.get('outBiddingZone_Domain'));return new Response(`<Document><TimeSeries><inBiddingZone_Domain.mRID>zone</inBiddingZone_Domain.mRID><curveType>A03</curveType><quantity_Measure_Unit.name>MAW</quantity_Measure_Unit.name><psrType>B12</psrType><Period><timeInterval><start>2026-11-03T00:00Z</start><end>2026-11-04T00:00Z</end></timeInterval><resolution>PT15M</resolution><Point><position>1</position><quantity>123</quantity></Point></Period></TimeSeries></Document>`);};
try{
 const request=area=>new Request('https://test.local/api/live/system?area='+area);
 const a=await (await liveEndpoint('system',{ENTSOE_TOKEN:'test'},request('NO1'),null)).json();assert.equal(a.area,'NO1');assert(domains.every(d=>d===LIVE_AREA_CONFIG.NO1.id));const count=calls;
 await liveEndpoint('system',{ENTSOE_TOKEN:'test'},request('NO1'),null);assert.equal(calls,count,'Same-region cache is reused');
 const b=await (await liveEndpoint('system',{ENTSOE_TOKEN:'test'},request('SE1'),null)).json();assert.equal(b.area,'SE1');assert.equal(calls,count+4,'A different region fetches its own data');
 assert.equal((await liveEndpoint('system',{},request('https://evil.example'),null)).status,400);
}finally{globalThis.fetch=realFetch;Date.now=realNow;}
const priceXml=sequence=>`<Document><TimeSeries><curveType>A03</curveType><price_Measure_Unit.name>MWH</price_Measure_Unit.name><currency_Unit.name>EUR</currency_Unit.name><classificationSequence_AttributeInstanceComponent.position>${sequence}</classificationSequence_AttributeInstanceComponent.position><contract_MarketAgreement.type>A01</contract_MarketAgreement.type><Period><timeInterval><start>2026-11-03T00:00Z</start><end>2026-11-04T00:00Z</end></timeInterval><resolution>PT15M</resolution><Point><position>1</position><price.amount>${sequence===1?100:200}</price.amount></Point></Period></TimeSeries></Document>`;
const priceSeries=[...parseLiveXml(priceXml(2),{kind:'price'}),...parseLiveXml(priceXml(1),{kind:'price'})];assert.equal(dayAheadPriceIntervals(priceSeries,'DELU',now-900,now).get(now-900),100,'DE/LU secondary auction never contaminates SDAC');
console.log('Live scope: 17 areas, no national fallback, area-filtered events/reactors, aligned directional flows, isolated caches and fixed upstream allowlist passed.');
