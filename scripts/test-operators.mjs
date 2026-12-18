import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {OPERATOR_REACTORS,mergeOperatorReadings,operatorCoverage,liveEndpoint,fetchLivePart,OPERATOR_PAGE} from '../worker/live-data.mjs';
import {readOperatorHtml} from './operator-html.mjs';
const now=Date.parse('2026-12-18T09:00:00Z')/1000;
const readings=(time=now-60)=>OPERATOR_REACTORS.map(reactor=>({reactor,mw:1000,time,source:reactor==='OSKARSHAMN-3'?'OKG':'Vattenfall'}));
const old={fetchedAt:now-17*86400,units:readings(now-17*86400),errors:[]};
const okg={fetchedAt:now,units:[{...readings()[5],mw:0}],errors:['Vattenfall']};
const copy=JSON.stringify(old),merged=mergeOperatorReadings(old,okg,{now});
assert.equal(merged.units.length,6);assert.equal(operatorCoverage(merged,now),1);assert.equal(merged.status,'partial');
assert.equal(merged.units[5].mw,0,'A genuine current zero replaces an older nonzero value');
assert.equal(merged.units[5].time,now-60);assert(!merged.units[5].retained);
assert.equal(merged.units[0].time,now-17*86400,'Retained units keep their original measurement timestamp');assert(merged.units[0].retained);
assert.equal(JSON.stringify(old),copy,'No mutation of archived readings');
const restored=mergeOperatorReadings(merged,{fetchedAt:now,units:readings(),errors:[]},{now});
assert.equal(restored.status,'ok');assert.equal(operatorCoverage(restored,now),6);assert(restored.units.every(u=>!u.retained));assert.deepEqual(restored.errors,[]);
const lostOkg=mergeOperatorReadings(restored,{fetchedAt:now+60,units:readings().slice(0,5),errors:['OKG']},{now:now+60});
assert.equal(lostOkg.units[5].time,now-60);assert(lostOkg.units[5].retained);assert.equal(operatorCoverage(lostOkg,now+60),5);
const stale=mergeOperatorReadings(null,{units:readings(now-3600),errors:[]},{now});assert.equal(stale.status,'partial');assert.equal(operatorCoverage(stale,now),0);
const missingTime=mergeOperatorReadings(restored,{units:[{...readings()[0],time:null}],errors:[]},{now});assert.equal(missingTime.units[0].time,now-60);
const future=mergeOperatorReadings(restored,{units:[{...readings()[0],time:now+3600}],errors:[]},{now});assert.equal(future.units[0].time,now-60);assert(future.errors.includes('operator_reading_invalid'));
const bad=mergeOperatorReadings(restored,{units:[{...readings()[0],mw:-1}],errors:[]},{now});assert.equal(bad.units[0].mw,1000);
const duplicate=mergeOperatorReadings(null,{units:[readings()[0],readings()[0],readings()[0]],errors:[]},{now});assert.equal(duplicate.units.length,0,'Three duplicates cannot restore an ambiguous unit');
const older=mergeOperatorReadings(restored,{units:readings(now-120),errors:[]},{now});assert.equal(older.units[0].time,now-60);assert(older.errors.includes('operator_older_reading'));
assert.equal(mergeOperatorReadings(null,{units:[],errors:['OKG','Vattenfall']},{now}).status,'unavailable');
await assert.rejects(readOperatorHtml('https://untrusted.example/'),'Node HTML reader has a fixed URL allowlist');

// A fresh OKG response must not be discarded just because Vattenfall is down.
const originalFetch=globalThis.fetch,realNow=Date.now;
Date.now=()=>now*1000;
let sourceCalls=0;
globalThis.fetch=async url=>{
 sourceCalls++;
 if(String(url).includes('group.vattenfall.com'))return new Response('blocked',{status:403});
 assert.equal(String(url),'https://okg.se/.netlify/functions/getReactorOutput');
 return Response.json({value:0,valueDate:'2026-12-18T09:59:00'});
};
try{
 const response=await liveEndpoint('operators',{},new Request('https://test.site/api/live/operators'),null,undefined,{operators:old});
 const d=await response.json();assert.equal(sourceCalls,2);assert.equal(d.units.length,6);assert.equal(d.units[5].mw,0);assert.equal(d.units[5].time,now-60);assert(d.units[0].retained);assert.equal(d.status,'partial');assert(d.errors.includes('Vattenfall'));
 // A collected reservoir can improve a reactor even when its envelope was
 // fetched before the latest partial Site response. Merge by measurement time.
 Date.now=()=>(now+120)*1000;
 const collected={fetchedAt:now-10,units:readings(now-30),errors:[]};
 globalThis.fetch=async url=>{assert.equal(new URL(url).pathname,'/v1/live');return new Response(zlib.gzipSync(JSON.stringify(collected)),{headers:{'X-Drift-Encoding':'gzip'}});};
 const waits=[];
 const next=await liveEndpoint('operators',{DRIFT_DATA_URL:'https://driftkollen-data.hakan-normark.workers.dev',DRIFT_READ_TOKEN:'test-reader'},new Request('https://test.site/api/live/operators'),{waitUntil:p=>waits.push(p)});
 const improved=await next.json();assert.equal(improved.units[0].time,now-30);assert.equal(improved.units[5].time,now-30);assert.equal(improved.fetchedAt,now);assert(improved.persisted);await Promise.all(waits);
 // The injected Node page transport is used only for the public fixed page.
 globalThis.fetch=async()=>Response.json({value:1440,valueDate:'2026-12-18T09:59:00'});
 const html=['Forsmark','Ringhals'].map((powerPlant,i)=>`<script data-json-data>${JSON.stringify({powerPlant,timestamp:new Date((now-60)*1000).toISOString(),blockProductionDataList:(i?['R3','R4']:['F1','F2','F3']).map(name=>({name,unit:'MW',production:1000}))})}</script>`).join('');
 const complete=await fetchLivePart('operators',{}, {now,operatorReader:async(url,format)=>{assert.equal(url,OPERATOR_PAGE);assert.equal(format,'html');return html;}});
 assert.equal(mergeOperatorReadings(null,complete,{now}).status,'ok');
}finally{Date.now=realNow;globalThis.fetch=originalFetch;}
console.log('Operators: source isolation, zero values, retained measurement times, recovery, out-of-order/invalid data and cold collected fallback passed.');
