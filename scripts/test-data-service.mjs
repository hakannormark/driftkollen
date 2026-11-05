import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {persistentSnapshot,persistentStatus,persistentLive} from '../worker/data-service.mjs';
import {renderCollectionStatus} from '../web/collection-status.mjs';
const env={DRIFT_DATA_URL:'https://driftkollen-data.hakan-normark.workers.dev',DRIFT_READ_TOKEN:'private-test-read-key'},original=globalThis.fetch;
let calls=0;
globalThis.fetch=async(url,opts)=>{calls++;assert.equal(new URL(url).origin,env.DRIFT_DATA_URL);assert.equal(opts.headers.Authorization,'Bearer '+env.DRIFT_READ_TOKEN);return new Response(zlib.gzipSync(JSON.stringify({meta:{test:true},fetchedAt:123,areas:[]})),{headers:{'X-Drift-Encoding':'gzip','X-Drift-Release':'release'}});};
try{
 const r=await persistentSnapshot(env,new Request('https://site/api/snapshot'),{});assert.equal(r.headers.get('Content-Encoding'),null);assert.match(r.headers.get('Content-Type'),/^application\/json/);assert.equal((await r.json()).meta.test,true);assert.equal(r.headers.get('X-Drift-Storage'),'persistent');assert.equal(r.headers.get('Cache-Control'),'public, max-age=300');
 assert.equal((await persistentLive('solar','all',env)).fetchedAt,123);
 const before=calls;assert.equal(await persistentSnapshot({...env,DRIFT_DATA_URL:'https://untrusted.test'},new Request('https://site'),{}),null);assert.equal(calls,before,'Read credential can only be sent to the configured fixed service');
 globalThis.fetch=async()=>{throw Error('offline')};assert.equal(await persistentSnapshot(env,new Request('https://site'),{}),null);assert.equal((await persistentStatus(env)).status,'unavailable');
 globalThis.fetch=async()=>Response.json({active:{id:'a',createdAt:'2026-11-03T12:00Z',rawKeys:['internal']},sources:[],runs:[],archive:{bytes:10},kvWrites:{used:410,limit:500,day:'2026-11-03',resetAt:'2026-11-04T00:00Z',scope:'driftkollen'}});const status=await persistentStatus(env);assert(status.configured);assert.equal(status.kvWrites.limit,500);assert(!JSON.stringify(status).includes('rawKeys'));
 const html=renderCollectionStatus({...status,sources:[{source:'umm',status:'failed',checked_at:'2026-11-03T12:00Z',successful_at:'2026-11-03T11:00Z'}]},{details:true,now:Date.parse('2026-11-03T13:00Z')/1000});assert(html.includes('tidigare utgåva bevarad'));assert(html.includes('410 av 500'));assert(html.includes('inte hela Cloudflare-kontots'));assert(html.includes('skrivbudget börjar ta slut'));assert(html.includes('Återställs'));const compact=renderCollectionStatus({...status,sources:[]});assert(compact.includes('skrivbudget börjar ta slut'));assert(!compact.includes('KV-skrivningar för Driftkollen:'));assert(!html.includes('NaN'));assert(!html.includes('undefined'));assert.equal(renderCollectionStatus({configured:false}),'');
 console.log('Persistent Site bridge: real JSON, safe encoding, fixed-origin secret use, fallback, live reads and honest source-status rendering passed.');
}finally{globalThis.fetch=original;}

// A missed collection is different from a source request that failed.
{
 const base={configured:true,active:{createdAt:'2026-11-04T16:21Z'},runs:[{started_at:'2026-11-04T16:19Z',finished_at:'2026-11-04T16:21Z'}],kvWrites:{used:285,limit:500},sources:[
  {source:'live',status:'ok',checked_at:'2026-11-04T16:21Z',successful_at:'2026-11-04T16:21Z'},
  {source:'umm',status:'ok',checked_at:'2026-11-04T16:21Z',successful_at:'2026-11-04T16:21Z'},
  {source:'entsoe',status:'ok',checked_at:'2026-11-04T07:48Z',successful_at:'2026-11-04T07:48Z',coverage_end:'2026-10-30'}]};
 const now=Date.parse('2026-11-04T18:45Z')/1000;
 const delayed=renderCollectionStatus(base,{now});
 assert(delayed.includes('Automatisk hämtning är försenad'));
 assert(delayed.includes('Liveläget: väntar på ny hämtning'));
 assert(delayed.includes('Senaste hämtningarna lyckades'));
 assert(delayed.includes('href="#method"'));
 assert(!delayed.includes('källproblem'));
 assert(!delayed.includes('Produktion per anläggning:'),'Normal D+5 production coverage is not an overdue daily collection');
 assert.equal(renderCollectionStatus(base,{now:now-3600}),'','Healthy recent collection needs no warning banner');
 const failed=renderCollectionStatus({...base,sources:[{...base.sources[0],status:'failed'}]},{now});
 assert(failed.includes('Uppdatering med källproblem'));
 assert(failed.includes('Liveläget: senaste hämtningen misslyckades'));
 assert(!failed.includes('Senaste hämtningarna lyckades'));
 const partial=renderCollectionStatus({...base,sources:[{...base.sources[0],status:'partial'}],kvWrites:{used:410,limit:500}},{now});
 assert(partial.includes('Liveläget: senaste hämtningen var ofullständig'));
 assert(partial.includes('skrivbudget börjar ta slut'),'Source issues must not hide the write-budget warning');
 assert(!partial.includes('En eller flera källor behöver kontrolleras'));
}

// Keep a long-lived server fallback without granting it a day-long browser TTL.
{
 const fs=await import('node:fs');const app=fs.readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8');
 const code=app.slice(app.indexOf('async function loadCollectionStatus(){'),app.indexOf('\nasync function loadLive(){'));
 const root={innerHTML:'prior status'},untouched={open:true};let rendered=0,tidied=0;
 const execute=new Function('$','fetch','renderCollectionStatus','tidyCopy','render','drawLive','document','historical',`let collectionStatus={configured:true},collectionCheckedAt=0,collectionLoading=false,page='method';${code};return loadCollectionStatus;`);
 const request=async path=>Response.json(path==='/api/history'?{months:[]}:{configured:true,history:{months:33}});
 const refreshStatus=execute(id=>id==='#collection-status'?root:untouched,request,d=>'months '+d.history.months,()=>tidied++,()=>rendered++,()=>{}, {activeElement:null},{});
 await refreshStatus();
 assert.equal(root.innerHTML,'months 33');assert.equal(rendered,0,'A background status update must not rebuild the page or close method disclosures');assert.equal(tidied,1);assert(untouched.open);
}
{
 const detail=renderCollectionStatus({configured:true,sources:[],history:{months:28,target:83,missing:55},maintenance:[{kind:'umm-audit',cycle:'2026-11-01',status:'deferred',retry_after:'2026-11-05T12:00Z',updated_at:'2026-11-05T10:00Z'}],scheduler:{status:'dispatched',checkedAt:'2026-11-05T09:20Z'},kvWrites:{used:100,limit:500,reserved:200,historyAvailable:200,protectedWrites:{live:150,umm:50}}},{details:true});
 assert(detail.includes('28 av 83'));assert(detail.includes('55 återstår'));assert(detail.includes('En hämtad månad kan ha luckor'));assert(detail.includes('Uppskjuten · återupptas automatiskt'));assert(detail.includes('inte att hämtningen är klar'));assert(detail.includes('200 skrivningar skyddas'));
 const deferred=renderCollectionStatus({configured:true,sources:[{source:'entsoe',status:'deferred'}]});assert(deferred.includes('Hämtning väntar på skrivbudget'));assert(!deferred.includes('källproblem'));
 assert(!detail.includes('undefined'));assert(!detail.includes('NaN'));
}
const priorCaches=globalThis.caches;let stored=null;const pending=[];
globalThis.caches={default:{async match(){return stored?.clone();},async put(key,response){stored=response;}}};
try{
 globalThis.fetch=async()=>new Response(zlib.gzipSync('{"revision":1}'),{headers:{'X-Drift-Encoding':'gzip','X-Drift-Release':'one'}});
 const response=await persistentSnapshot(env,new Request('https://site/api/snapshot'),{waitUntil:p=>pending.push(p)});await Promise.all(pending);assert.equal(response.headers.get('Cache-Control'),'public, max-age=300');assert.equal(stored.headers.get('Cache-Control'),'public, max-age=86400');
 globalThis.fetch=async()=>{throw Error('offline')};
 const fresh=await persistentSnapshot(env,new Request('https://site/api/snapshot'),{});assert.equal(fresh.headers.get('Cache-Control'),'public, max-age=300');assert.equal((await fresh.json()).revision,1);
 const headers=new Headers(stored.headers);headers.set('X-Drift-Checked-At',String(Date.now()/1000-301));stored=new Response(await stored.text(),{headers});
 const fallback=await persistentSnapshot(env,new Request('https://site/api/snapshot'),{});assert.equal(fallback.headers.get('X-Drift-Stale'),'1');assert.equal(fallback.headers.get('Cache-Control'),'no-store');assert.equal((await fallback.json()).revision,1);
 globalThis.fetch=async()=>new Response(zlib.gzipSync('{"revision":2}'),{headers:{'X-Drift-Encoding':'gzip','X-Drift-Release':'two'}});
 const updated=await persistentSnapshot(env,new Request('https://site/api/snapshot'),{});assert.equal((await updated.json()).revision,2,'A stale cache rechecks the current server release');
}finally{globalThis.fetch=original;if(priorCaches===undefined)delete globalThis.caches;else globalThis.caches=priorCaches;}
