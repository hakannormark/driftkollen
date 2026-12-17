// This API is machine-only. The public Site remains the user interface.
import {DAILY_WRITE_LIMIT,WORK_CLASSES,readBudget,dispatchCollection} from './collection-policy.mjs';
import {retrieve,reserveDelete,archiveCandidates,moveOriginal} from './cold-archive.mjs';
const dataHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(body,status=200)=>Response.json(body,{status,headers:dataHeaders});
const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||b.length<32)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;};
const keyOK=k=>typeof k==='string'&&/^(raw|snapshots|seed|live|history)\/[a-zA-Z0-9_./-]{1,190}$/.test(k)&&!k.includes('..');
const hashOK=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h);
const stampOK=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&Date.parse(s)<=Date.now()+300000;
const stampFutureOK=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&Date.parse(s)<=Date.now()+8*86400000;
const idOK=s=>typeof s==='string'&&/^[a-zA-Z0-9_.:-]{1,120}$/.test(s);
async function body(request){const text=await request.text();if(text.length>100000)throw Error('invalid_request');return JSON.parse(text);}
async function object(env,key){
 const d=await env.ARCHIVE.getWithMetadata(key,{type:'stream'});if(d.value)return {body:d.value,size:d.metadata?.bytes};
 const archived=await env.DB.prepare('SELECT url FROM object_archives WHERE key=?').bind(key).first();if(!archived)return null;
 const bytes=await retrieve(env,key,archived.url);return {body:bytes,size:bytes.byteLength};
}
async function active(env){const row=await env.DB.prepare("SELECT value FROM state WHERE key='active'").first();if(!row?.value)return null;return env.DB.prepare('SELECT * FROM releases WHERE id=?').bind(row.value).first();}
export default {async scheduled(event,env,ctx){ctx.waitUntil(dispatchCollection(env));},async fetch(request,env){
 const auth=request.headers.get('Authorization')?.replace(/^Bearer /,''),write=same(auth,env.WRITE_TOKEN),read=write||same(auth,env.READ_TOKEN);
 if(!read)return json({error:'unauthorized'},401);
 const u=new URL(request.url),path=u.pathname,method=request.method;
 if(!['GET','HEAD'].includes(method)&&!write)return json({error:'forbidden'},403);
 try{
  if(path.startsWith('/v1/archive/')){
   if(!write)return json({error:'forbidden'},403);
   if(path==='/v1/archive/verify'&&method==='POST'){
    const row=await env.DB.prepare('SELECT a.key,a.url,o.bytes FROM object_archives a JOIN objects o ON o.key=a.key WHERE a.evicted_at IS NOT NULL ORDER BY a.verified_at,a.key LIMIT 1').first();
    if(!row)return json({checked:0});
    const bytes=await retrieve(env,row.key,row.url);if(bytes.byteLength!==row.bytes)throw Error('archive_size_mismatch');
    await env.DB.prepare('UPDATE object_archives SET verified_at=? WHERE key=?').bind(new Date().toISOString(),row.key).run();return json({checked:1});
   }
   if(path==='/v1/archive/candidates'&&method==='GET')return json({objects:await archiveCandidates(env)});
   if(path==='/v1/archive/move'&&method==='POST'){const result=await moveOriginal(env,await body(request));return json(result,result.status||200);}
  }
  if(path==='/v1/scheduler/dispatch'&&method==='POST')return json(await dispatchCollection(env));
  if(path==='/v1/backfill'&&method==='POST'){
   const d=await body(request);if(typeof d.enabled!=='boolean')return json({error:'invalid_backfill'},400);
   await env.DB.prepare("INSERT INTO state(key,value) VALUES ('backfill:enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(String(d.enabled)).run();return json({enabled:d.enabled});
  }
  if(path==='/v1/lease'&&method==='POST'){
   const d=await body(request),now=Date.now();if(!idOK(d.owner)||!['acquire','release'].includes(d.action))return json({error:'invalid_lease'},400);
   if(d.action==='release'){await env.DB.prepare('DELETE FROM collector_lease WHERE id=1 AND owner=?').bind(d.owner).run();return json({ok:true});}
   const r=await env.DB.prepare('INSERT INTO collector_lease(id,owner,expires_at) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at WHERE collector_lease.expires_at<? OR collector_lease.owner=excluded.owner').bind(d.owner,now+30*60000,now).run();
   return json({acquired:r.meta.changes===1});
  }
  if(path==='/v1/maintenance'&&['GET','POST'].includes(method)){
   if(method==='GET'){const [r,cursor]=await Promise.all([env.DB.prepare("SELECT * FROM maintenance_tasks WHERE status<>'succeeded' ORDER BY cycle,kind LIMIT 100").all(),env.DB.prepare("SELECT month FROM maintenance_tasks WHERE kind='production-history' AND status='succeeded' ORDER BY updated_at DESC LIMIT 1").first()]);return json({tasks:r.results,productionCursor:cursor?.month||null});}
   const d=await body(request);
   if(!idOK(d.id)||!['umm-audit','production-history','verify-backup','history-refresh','history-recent'].includes(d.kind)||!/^20\d\d-\d\d-\d\d$/.test(d.cycle)||d.month&&!/^20\d\d-(0[1-9]|1[0-2])$/.test(d.month)||!['pending','running','deferred','failed','succeeded'].includes(d.status)||d.retryAfter&&!stampFutureOK(d.retryAfter))return json({error:'invalid_maintenance'},400);
   const args=[d.id,d.kind,d.cycle,d.month||null,d.status,new Date().toISOString(),d.retryAfter||null,JSON.stringify(d.detail||{})];
   const query=d.status==='pending'?'INSERT OR IGNORE INTO maintenance_tasks VALUES (?,?,?,?,?,?,?,?)':'INSERT INTO maintenance_tasks VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,retry_after=excluded.retry_after,detail_json=excluded.detail_json';
   await env.DB.prepare(query).bind(...args).run();return json({ok:true});
  }
  if(path==='/v1/budget'&&method==='GET'){
   const cls=u.searchParams.get('class')||'maintenance';if(!WORK_CLASSES.includes(cls))return json({error:'invalid_work_class'},400);
   return json(await readBudget(env,cls));
  }
  if(path==='/v1/history-index'&&method==='GET'){
   const rows=await env.DB.prepare("SELECT month,fetched_at,json_extract(meta_json,'$.from') AS from_time,json_extract(meta_json,'$.to') AS to_time,json_extract(meta_json,'$.areas') AS areas_json,json_extract(meta_json,'$.sourcesOK') AS sources_ok,json_extract(meta_json,'$.sourcesTotal') AS sources_total FROM history_months ORDER BY month").all();
   const failed=await env.DB.prepare("SELECT value FROM state WHERE key LIKE 'history-failed:%'").all();
   return json({months:rows.results.map(r=>({month:r.month,fetchedAt:r.fetched_at,from:r.from_time,to:r.to_time,areas:r.areas_json?JSON.parse(r.areas_json):[],sourcesOK:r.sources_ok,sourcesTotal:r.sources_total})),failures:failed.results.map(r=>JSON.parse(r.value))});
  }
  if(path==='/v1/history-meta'&&method==='GET'){
   const month=u.searchParams.get('month');if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month||''))return json({error:'invalid_month'},400);
   const row=await env.DB.prepare('SELECT meta_json FROM history_months WHERE month=?').bind(month).first();return row?json(JSON.parse(row.meta_json)):json({error:'not_found'},404);
  }
  if(path==='/v1/history-failure'&&method==='POST'){
   const d=await body(request);if(typeof d.month!=='string'||!/^20\d\d-(0[1-9]|1[0-2])$/.test(d.month))return json({error:'invalid_month'},400);
   const value={month:d.month,checkedAt:new Date().toISOString(),retryAfter:new Date(Date.now()+6*3600000).toISOString()};await env.DB.prepare('INSERT INTO state(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind('history-failed:'+d.month,JSON.stringify(value)).run();return json({ok:true});
  }
  if(path==='/v1/history'&&['GET','POST'].includes(method)){
   const d=method==='POST'?await body(request):{month:u.searchParams.get('month')};
   if(typeof d.month!=='string'||!/^20\d\d-(0[1-9]|1[0-2])$/.test(d.month))return json({error:'invalid_month'},400);
   if(method==='POST'){
    if(!keyOK(d.key)||!d.key.startsWith('history/')||!stampOK(d.fetchedAt)||!d.meta||!Array.isArray(d.meta.rawKeys)||!d.meta.rawKeys.every(keyOK))return json({error:'invalid_history'},400);
    for(const key of [d.key,...d.meta.rawKeys])if(!await env.DB.prepare('SELECT key FROM objects WHERE key=?').bind(key).first())return json({error:'history_object_missing'},409);
    await env.DB.batch([
     env.DB.prepare('INSERT OR IGNORE INTO history_revisions(month,object_key,fetched_at,meta_json) VALUES (?,?,?,?)').bind(d.month,d.key,d.fetchedAt,JSON.stringify(d.meta)),
     env.DB.prepare('INSERT INTO history_months(month,object_key,fetched_at,meta_json) VALUES (?,?,?,?) ON CONFLICT(month) DO UPDATE SET object_key=excluded.object_key,fetched_at=excluded.fetched_at,meta_json=excluded.meta_json WHERE excluded.fetched_at>history_months.fetched_at').bind(d.month,d.key,d.fetchedAt,JSON.stringify(d.meta)),
     env.DB.prepare('DELETE FROM state WHERE key=?').bind('history-failed:'+d.month)
    ]);return json({ok:true});
   }
   let row=await env.DB.prepare('SELECT object_key,fetched_at FROM history_months WHERE month=?').bind(d.month).first();if(!row)return json({error:'not_found'},404);let blob=await object(env,row.object_key),stale=false;
   if(!blob){const old=await env.DB.prepare('SELECT object_key,fetched_at FROM history_revisions WHERE month=? AND object_key<>? ORDER BY fetched_at DESC LIMIT 1').bind(d.month,row.object_key).first();if(old){row=old;blob=await object(env,row.object_key);stale=!!blob;}}
   if(!blob)return json({error:'history_not_yet_visible'},503);
   return new Response(blob.body,{headers:{...dataHeaders,'Content-Type':'application/octet-stream','X-Drift-Encoding':'gzip','X-Drift-Fetched-At':row.fetched_at,'X-Drift-Stale':stale?'1':'0'}});
  }
  if(path==='/v1/status'&&method==='GET'){
   const day=new Date().toISOString().slice(0,10);
   const [release,sources,runs,usage,quota,tasks,history,scheduler,backfill]=await Promise.all([active(env),env.DB.prepare('SELECT * FROM source_status ORDER BY source').all(),env.DB.prepare('SELECT * FROM runs ORDER BY started_at DESC LIMIT 12').all(),env.DB.prepare('SELECT object_count AS count,bytes FROM storage_usage WHERE id=1').first(),env.DB.prepare('SELECT writes FROM write_quotas WHERE day=?').bind(day).first(),env.DB.prepare("SELECT * FROM maintenance_tasks ORDER BY cycle DESC,kind LIMIT 16").all(),env.DB.prepare("SELECT month,json_extract(meta_json,'$.sourcesOK') AS sources_ok,json_extract(meta_json,'$.sourcesTotal') AS sources_total FROM history_months ORDER BY month").all(),env.DB.prepare("SELECT value FROM state WHERE key='scheduler:status'").first(),env.DB.prepare("SELECT value FROM state WHERE key='backfill:enabled'").first()]);
   const cold=await env.DB.prepare('SELECT COUNT(*) AS count,COALESCE(SUM(o.bytes),0) AS bytes FROM object_archives a JOIN objects o ON o.key=a.key WHERE a.evicted_at IS NOT NULL').first();
   const deletes=await env.DB.prepare('SELECT deletes FROM delete_quotas WHERE day=?').bind(day).first();
   const budget=await readBudget(env,'history'),target=(new Date().getUTCFullYear()-2020)*12+new Date().getUTCMonth()+1;
   return json({active:release?JSON.parse(release.manifest_json):null,sources:sources.results,runs:runs.results,archive:{...usage,cold,limit:800000000,deleteLimit:500,deletes:deletes?.deletes||0},kvWrites:{day,used:quota?.writes||0,limit:DAILY_WRITE_LIMIT,resetAt:new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString(),scope:'driftkollen',historyAvailable:budget.available,reserved:budget.reserved,protectedWrites:budget.protectedWrites},maintenance:tasks.results,history:{months:history.results.length,target,missing:Math.max(0,target-history.results.length),autoBackfill:backfill?.value==='true',first:history.results[0]?.month||null,last:history.results.at(-1)?.month||null,partialMonths:history.results.filter(r=>r.sources_ok<r.sources_total).length},scheduler:scheduler?JSON.parse(scheduler.value):{status:env.GITHUB_DISPATCH_TOKEN?'waiting':'not_configured'}});
  }
  if(path==='/v1/manifest'&&method==='GET'){const release=await active(env);return release?json(JSON.parse(release.manifest_json)):json({error:'not_initialized'},404);}
  if(path==='/v1/live'&&['GET','POST'].includes(method)){
   const d=method==='POST'?await body(request):{part:u.searchParams.get('part')};
   if(typeof d.part!=='string'||!/^(system:(all|SE[1-4])|(flows|prices|solar|operators):all)$/.test(d.part))return json({error:'invalid_live_part'},400);
   if(method==='POST'){
    if(!keyOK(d.key)||!d.key.startsWith('live/')||!Number.isFinite(d.fetchedAt)||d.fetchedAt>Date.now()/1000+300||!idOK(d.runId))return json({error:'invalid_live_update'},400);
    const exists=await env.DB.prepare('SELECT key FROM objects WHERE key=?').bind(d.key).first();if(!exists)return json({error:'live_object_missing'},409);
    await env.DB.prepare('INSERT INTO live_heads(part,object_key,fetched_at,run_id) VALUES (?,?,?,?) ON CONFLICT(part) DO UPDATE SET object_key=excluded.object_key,fetched_at=excluded.fetched_at,run_id=excluded.run_id WHERE excluded.fetched_at>live_heads.fetched_at').bind(d.part,d.key,d.fetchedAt,d.runId).run();return json({ok:true});
   }
   const head=await env.DB.prepare('SELECT * FROM live_heads WHERE part=?').bind(d.part).first();if(!head)return json({error:'not_found'},404);const blob=await object(env,head.object_key);if(!blob)return json({error:'live_not_yet_visible'},503);
   return new Response(blob.body,{headers:{...dataHeaders,'Content-Type':'application/octet-stream','X-Drift-Encoding':'gzip'}});
  }
  if(path==='/v1/release'&&method==='GET'){const id=u.searchParams.get('id');if(!hashOK(id))return json({error:'invalid_id'},400);const r=await env.DB.prepare('SELECT manifest_json FROM releases WHERE id=?').bind(id).first();return r?json(JSON.parse(r.manifest_json)):json({error:'not_found'},404);}
  if(path==='/v1/prune'&&method==='POST'){
   // Only materialized convenience copies are pruned. Immutable reconstruction
   // parts, raw responses, manifests and revision indexes are never deleted.
   const rows=await env.DB.prepare("SELECT r.snapshot_key FROM releases r JOIN objects o ON r.snapshot_key=o.key WHERE json_extract(r.manifest_json,'$.partsKey') IS NOT NULL AND r.snapshot_key NOT IN (SELECT snapshot_key FROM releases ORDER BY created_at DESC LIMIT 7) AND r.id<>(SELECT value FROM state WHERE key='active') AND r.id<>COALESCE((SELECT previous_id FROM releases WHERE id=(SELECT value FROM state WHERE key='active')),'') ORDER BY r.created_at LIMIT 10").all();let removed=0;
   for(const r of rows.results){if(!r.snapshot_key.startsWith('snapshots/'))continue;const exists=await env.DB.prepare('SELECT key FROM objects WHERE key=?').bind(r.snapshot_key).first();if(!exists)continue;if(!await reserveDelete(env))break;await env.ARCHIVE.delete(r.snapshot_key);await env.DB.prepare('DELETE FROM objects WHERE key=?').bind(r.snapshot_key).run();removed++;}return json({removed});
  }
  if(path==='/v1/snapshot'&&['GET','HEAD'].includes(method)){
   let release=await active(env);if(!release)return json({error:'not_initialized'},404);let blob=await object(env,release.snapshot_key);if(!blob&&release.previous_id){release=await env.DB.prepare('SELECT * FROM releases WHERE id=?').bind(release.previous_id).first();if(release)blob=await object(env,release.snapshot_key);}if(!blob)return json({error:'snapshot_not_yet_visible'},503);
   return new Response(method==='HEAD'?null:blob.body,{headers:{...dataHeaders,'Content-Type':'application/octet-stream','X-Drift-Encoding':'gzip','X-Drift-Release':release.id}});
  }
  if(path==='/v1/blob'&&['GET','HEAD','PUT'].includes(method)){
   const key=u.searchParams.get('key');if(!keyOK(key))return json({error:'invalid_key'},400);
   if(method==='PUT'){
    const hash=request.headers.get('X-Content-SHA256'),bytes=Number(request.headers.get('Content-Length'));if(!hashOK(hash)||!Number.isInteger(bytes)||bytes<1||bytes>8000000||!key.includes(hash))return json({error:'invalid_upload'},400);
    const old=await env.DB.prepare('SELECT key FROM objects WHERE key=?').bind(key).first();if(old)return json({key,existing:true});
    const usage=await env.DB.prepare('SELECT bytes FROM storage_usage WHERE id=1').first();if(usage.bytes+bytes>800000000)return json({error:'archive_budget_reached'},507);
    const buffer=await request.arrayBuffer();if(buffer.byteLength!==bytes)return json({error:'wrong_upload_size'},400);const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),v=>v.toString(16).padStart(2,'0')).join('');if(actual!==hash)return json({error:'checksum_mismatch'},400);
    const workClass=request.headers.get('X-Drift-Work-Class')||'maintenance';if(!WORK_CLASSES.includes(workClass))return json({error:'invalid_work_class'},400);
    const budget=await readBudget(env,workClass),day=budget.day;await env.DB.prepare('INSERT OR IGNORE INTO write_quotas(day,writes) VALUES (?,0)').bind(day).run();const reserved=await env.DB.prepare('UPDATE write_quotas SET writes=writes+1 WHERE day=? AND writes<?').bind(day,budget.ceiling).run();if(reserved.meta.changes!==1)return json({error:budget.used>=DAILY_WRITE_LIMIT?'daily_write_budget_reached':'priority_budget_reserved',resetAt:budget.resetAt},429);await env.ARCHIVE.put(key,buffer,{metadata:{bytes}});
    await env.DB.prepare('INSERT OR IGNORE INTO objects(key,bytes,created_at) VALUES (?,?,?)').bind(key,bytes,new Date().toISOString()).run();return json({key,bytes});
   }
   const blob=await object(env,key);if(!blob)return json({error:'not_found'},404);return new Response(method==='HEAD'?null:blob.body,{headers:{...dataHeaders,'Content-Type':'application/octet-stream','Content-Length':String(blob.size)}});
  }
  if(path==='/v1/run'&&method==='POST'){
   const d=await body(request);if(!idOK(d.id)||!['bootstrap','umm','production','audit','live','umm-audit','production-history'].includes(d.kind)||!stampOK(d.startedAt)||!['running','succeeded','partial','failed','deferred'].includes(d.status)||d.finishedAt&&!stampOK(d.finishedAt))return json({error:'invalid_run'},400);
   await env.DB.prepare('INSERT INTO runs(id,kind,started_at,finished_at,status,summary_json) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET finished_at=excluded.finished_at,status=excluded.status,summary_json=excluded.summary_json').bind(d.id,d.kind,d.startedAt,d.finishedAt||null,d.status,JSON.stringify(d.summary||{})).run();return json({ok:true});
  }
  if(path==='/v1/checks'&&method==='POST'){
   const d=await body(request);if(!idOK(d.runId)||!Array.isArray(d.checks)||d.checks.length>10)return json({error:'invalid_checks'},400);
   const allowed=['umm','esett','entsoe','solar','live','pris','capacity'];
   for(const c of d.checks)if(!allowed.includes(c.source)||!stampOK(c.checkedAt)||!['ok','partial','failed','seed','deferred'].includes(c.status)||c.error&&!/^[a-z_]{1,80}$/.test(c.error))return json({error:'invalid_checks'},400);
   if(!d.checks.length)return json({ok:true});
   await env.DB.batch(d.checks.map(c=>env.DB.prepare('INSERT INTO source_status(source,checked_at,successful_at,coverage_end,status,error,run_id) VALUES (?,?,?,?,?,?,?) ON CONFLICT(source) DO UPDATE SET checked_at=excluded.checked_at,successful_at=CASE WHEN excluded.status=\'ok\' THEN excluded.successful_at ELSE source_status.successful_at END,coverage_end=COALESCE(excluded.coverage_end,source_status.coverage_end),status=excluded.status,error=excluded.error,run_id=excluded.run_id').bind(c.source,c.checkedAt,c.status==='ok'?c.checkedAt:null,c.coverageEnd||null,c.status,c.error||null,d.runId)));return json({ok:true});
  }
  if(path==='/v1/index'&&method==='POST'){
   const d=await body(request);if(!Array.isArray(d.chains)||d.chains.length>20)return json({error:'invalid_index'},400);
   for(const c of d.chains)if(!idOK(c.id)||!hashOK(c.hash)||!Number.isInteger(c.version)||c.version<1||!Number.isFinite(c.publishedAt)||typeof c.publisher!=='string'||c.publisher.length>500)return json({error:'invalid_index'},400);
   await env.DB.batch(d.chains.map(c=>env.DB.prepare('INSERT INTO chains(id,publisher,version,published_at,complete,content_hash) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET publisher=excluded.publisher,version=excluded.version,published_at=excluded.published_at,complete=excluded.complete,content_hash=excluded.content_hash WHERE chains.content_hash<>excluded.content_hash').bind(c.id,c.publisher,c.version,c.publishedAt,c.complete?1:0,c.hash)));return json({ok:true});
  }
  if(path==='/v1/revisions'&&method==='POST'){
   const d=await body(request);if(!Array.isArray(d.revisions)||d.revisions.length>20)return json({error:'invalid_revisions'},400);
   for(const r of d.revisions)if(!idOK(r.id)||!Number.isInteger(r.version)||r.version<1||!hashOK(r.hash)||!keyOK(r.rawKey)||!stampOK(r.retrievedAt))return json({error:'invalid_revisions'},400);
   await env.DB.batch(d.revisions.map(r=>env.DB.prepare('INSERT OR IGNORE INTO chain_revisions(id,version,content_hash,raw_key,retrieved_at) VALUES (?,?,?,?,?)').bind(r.id,r.version,r.hash,r.rawKey,r.retrievedAt)));return json({ok:true});
  }
  if(path==='/v1/commit'&&method==='POST'){
   const d=await body(request);if(!hashOK(d.id)||!keyOK(d.snapshotKey)||!Array.isArray(d.rawKeys)||d.rawKeys.length>40||!d.rawKeys.every(keyOK)||!stampOK(d.createdAt)||typeof d.previousId!=='string'||d.previousId!==''&&!hashOK(d.previousId))return json({error:'invalid_release'},400);
   const current=await active(env);if(current?.id===d.id)return json({ok:true,existing:true});if((current?.id||'')!==d.previousId)return json({error:'release_conflict'},409);
   if(d.partsKey&&(!keyOK(d.partsKey)||!d.partsKey.startsWith('seed/')))return json({error:'invalid_archive_key'},400);
   for(const key of [d.snapshotKey,...d.rawKeys,...(d.partsKey?[d.partsKey]:[])])if(!await env.DB.prepare('SELECT key FROM objects WHERE key=?').bind(key).first())return json({error:'release_object_missing'},409);
   const results=await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO releases(id,snapshot_key,created_at,previous_id,manifest_json) SELECT ?,?,?,?,? WHERE (SELECT value FROM state WHERE key='active')=?").bind(d.id,d.snapshotKey,d.createdAt,d.previousId,JSON.stringify(d),d.previousId),
    env.DB.prepare("UPDATE state SET value=? WHERE key='active' AND value=?").bind(d.id,d.previousId)
   ]);if(results[1].meta.changes!==1)return json({error:'release_conflict'},409);return json({ok:true,id:d.id});
  }
  return json({error:'not_found'},404);
 }catch{return json({error:'operation_failed'},500);}
}};
