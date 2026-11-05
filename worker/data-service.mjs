const DATA_SERVICE_ORIGIN='https://driftkollen-data.hakan-normark.workers.dev';
function browserSnapshot(response){const headers=new Headers(response.headers);headers.set('Cache-Control','public, max-age=300');return new Response(response.body,{headers});}
async function dataServiceRead(path,env){
 if(env?.DRIFT_DATA_URL!==DATA_SERVICE_ORIGIN||!env?.DRIFT_READ_TOKEN)return null;
 const response=await fetch(DATA_SERVICE_ORIGIN+path,{headers:{Authorization:'Bearer '+env.DRIFT_READ_TOKEN,'User-Agent':'Driftkollen/1.0'},redirect:'manual',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('persistent_data_unavailable');return response;
}
export async function persistentSnapshot(env,request,ctx){
 if(env?.DRIFT_DATA_URL!==DATA_SERVICE_ORIGIN||!env?.DRIFT_READ_TOKEN)return null;
 const cache=globalThis.caches?.default,key=new Request(new URL('/internal-cache/persistent-snapshot-v1',request.url));let old=null;
 if(cache)try{old=await cache.match(key);if(old&&Date.now()/1000-Number(old.headers.get('X-Drift-Checked-At'))<300)return browserSnapshot(old);}catch{}
 try{
  const r=await dataServiceRead('/v1/snapshot',env);if(r.headers.get('X-Drift-Encoding')!=='gzip')throw Error('unexpected_snapshot_encoding');
  const response=new Response(r.body.pipeThrough(new DecompressionStream('gzip')),{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age=86400','X-Drift-Release':r.headers.get('X-Drift-Release'),'X-Drift-Storage':'persistent','X-Drift-Checked-At':String(Date.now()/1000)}});
  if(cache&&ctx?.waitUntil)ctx.waitUntil(cache.put(key,response.clone()));return browserSnapshot(response);
 }catch{if(old){const h=new Headers(old.headers);h.set('X-Drift-Stale','1');h.set('Cache-Control','no-store');return new Response(old.body,{headers:h});}return null;}
}
export async function persistentStatus(env){
 try{const r=await dataServiceRead('/v1/status',env);if(!r)return {configured:false};const d=await r.json();return {configured:true,active:d.active?{id:d.active.id,createdAt:d.active.createdAt,kind:d.active.kind,counts:d.active.counts}:null,sources:d.sources,runs:d.runs,archive:d.archive,kvWrites:d.kvWrites,history:d.history,maintenance:d.maintenance,scheduler:d.scheduler};}
 catch{return {configured:true,status:'unavailable'};}
}
export async function persistentLive(kind,area,env){
 try{const r=await dataServiceRead('/v1/live?part='+encodeURIComponent(kind+':'+area),env);if(!r||r.headers.get('X-Drift-Encoding')!=='gzip')return null;return await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();}catch{return null;}
}
export async function persistentHistory(month,env){
 try{const r=await dataServiceRead(month?'/v1/history?month='+encodeURIComponent(month):'/v1/history-index',env);if(!r)return null;if(!month)return await r.json();if(r.headers.get('X-Drift-Encoding')!=='gzip')return null;return new Response(r.body.pipeThrough(new DecompressionStream('gzip')),{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age=300','X-Drift-Fetched-At':r.headers.get('X-Drift-Fetched-At')||'','X-Drift-Stale':r.headers.get('X-Drift-Stale')||'0'}});}catch{return null;}
}
