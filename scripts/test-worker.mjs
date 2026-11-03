import assert from 'node:assert/strict';import worker from '../worker/index.js';
const call=(path,method='GET')=>worker.fetch(new Request('https://test.local'+path,{method}),{},{});
// The response body itself must be JSON, even when a gateway removes or rewrites
// transport encoding headers. A test that manually gunzips masks this regression.
let r=await call('/api/snapshot');assert.equal(r.status,200);assert.equal(r.headers.get('content-encoding'),null);assert.match(r.headers.get('content-type'),/^application\/json/);let data=await r.json();assert.equal(data.meta.versionCount,29979);assert.equal(data.threads.length,10949);
let head=await call('/api/snapshot','HEAD');assert.equal(head.status,200);assert.equal(await head.text(),'');assert.equal(head.headers.get('content-encoding'),null);
for(const path of ['/','/style.css?v=version','/app.mjs?v=version','/analytics.mjs','/incident-bars.mjs','/reactor-year.mjs','/reactor-production.mjs','/live-dashboard.mjs','/live-map.mjs','/map-geography.mjs','/live-zones.mjs','/live-prices.mjs','/live-solar.mjs','/collection-status.mjs','/solar-model.mjs','/map-license.txt']){r=await call(path);assert.equal(r.status,200);assert((await r.text()).length>100)}
assert.equal((await call('/api/live/unknown')).status,404);
assert.equal((await call('/not-found')).status,404);assert.equal((await call('/api/latest','POST')).status,405);
const originalFetch=globalThis.fetch;let queried;
globalThis.fetch=async u=>{queried=new URL(u);return new Response(JSON.stringify({items:[],total:0}),{headers:{'Content-Type':'application/json'}})};
r=await call('/api/latest?url=https://malicious.example');assert.equal(r.status,200);assert.equal(queried.hostname,'ummapi.nordpoolgroup.com');assert.equal(queried.searchParams.getAll('areas').length,4);assert.equal(queried.searchParams.get('limit'),'1000');assert.equal(queried.searchParams.has('url'),false);
globalThis.fetch=async()=>new Response('upstream limit',{status:429});r=await call('/api/latest');assert.equal(r.status,503);assert.equal((await r.json()).status,429);globalThis.fetch=originalFetch;
console.log('Worker: direkt JSON-läsning, HEAD, alla webbrutter, metodbegränsning, fast källproxy och säkert felutfall godkända.');
