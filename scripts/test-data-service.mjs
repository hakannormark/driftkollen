import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {persistentSnapshot,persistentStatus,persistentLive} from '../worker/data-service.mjs';
import {renderCollectionStatus} from '../web/collection-status.mjs';
const env={DRIFT_DATA_URL:'https://driftkollen-data.hakan-normark.workers.dev',DRIFT_READ_TOKEN:'private-test-read-key'},original=globalThis.fetch;
let calls=0;
globalThis.fetch=async(url,opts)=>{calls++;assert.equal(new URL(url).origin,env.DRIFT_DATA_URL);assert.equal(opts.headers.Authorization,'Bearer '+env.DRIFT_READ_TOKEN);return new Response(zlib.gzipSync(JSON.stringify({meta:{test:true},fetchedAt:123,areas:[]})),{headers:{'X-Drift-Encoding':'gzip','X-Drift-Release':'release'}});};
try{
 const r=await persistentSnapshot(env,new Request('https://site/api/snapshot'),{});assert.equal(r.headers.get('Content-Encoding'),null);assert.match(r.headers.get('Content-Type'),/^application\/json/);assert.equal((await r.json()).meta.test,true);assert.equal(r.headers.get('X-Drift-Storage'),'persistent');
 assert.equal((await persistentLive('solar','all',env)).fetchedAt,123);
 const before=calls;assert.equal(await persistentSnapshot({...env,DRIFT_DATA_URL:'https://untrusted.test'},new Request('https://site'),{}),null);assert.equal(calls,before,'Read credential can only be sent to the configured fixed service');
 globalThis.fetch=async()=>{throw Error('offline')};assert.equal(await persistentSnapshot(env,new Request('https://site'),{}),null);assert.equal((await persistentStatus(env)).status,'unavailable');
 globalThis.fetch=async()=>Response.json({active:{id:'a',createdAt:'2026-11-03T12:00Z',rawKeys:['internal']},sources:[],runs:[],archive:{bytes:10},kvWrites:{used:410,limit:500,day:'2026-11-03',resetAt:'2026-11-04T00:00Z',scope:'driftkollen'}});const status=await persistentStatus(env);assert(status.configured);assert.equal(status.kvWrites.limit,500);assert(!JSON.stringify(status).includes('rawKeys'));
 const html=renderCollectionStatus({...status,sources:[{source:'umm',status:'failed',checked_at:'2026-11-03T12:00Z',successful_at:'2026-11-03T11:00Z'}]},{details:true,now:Date.parse('2026-11-03T13:00Z')/1000});assert(html.includes('tidigare utgåva bevarad'));assert(html.includes('410 av 500'));assert(html.includes('inte hela Cloudflare-kontots'));assert(html.includes('skrivbudget börjar ta slut'));assert(html.includes('Återställs'));const compact=renderCollectionStatus({...status,sources:[]});assert(compact.includes('skrivbudget börjar ta slut'));assert(!compact.includes('KV-skrivningar för Driftkollen:'));assert(!html.includes('NaN'));assert(!html.includes('undefined'));assert.equal(renderCollectionStatus({configured:false}),'');
 console.log('Persistent Site bridge: real JSON, safe encoding, fixed-origin secret use, fallback, live reads and honest source-status rendering passed.');
}finally{globalThis.fetch=original;}
