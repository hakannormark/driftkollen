import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import worker from '../cloudflare/data-worker.mjs';
const sql=new DatabaseSync(':memory:');for(const name of ['0001_collection.sql','0002_usage_and_live.sql','0003_hourly_history.sql','0004_history_revisions.sql','0005_maintenance.sql'])sql.exec(fs.readFileSync(new URL('../cloudflare/migrations/'+name,import.meta.url),'utf8'));
class Statement{constructor(query){this.query=query;this.args=[];}bind(...args){this.args=args;return this;}async first(){return sql.prepare(this.query).all(...this.args)[0]||null;}async all(){return {results:sql.prepare(this.query).all(...this.args)};}async run(){const r=sql.prepare(this.query).run(...this.args);return {meta:{changes:Number(r.changes)}};}}
const values=new Map(),invisible=new Set(),env={READ_TOKEN:'r'.repeat(43),WRITE_TOKEN:'w'.repeat(43),DB:{prepare:q=>new Statement(q),async batch(statements){if(!statements.length)throw Error('D1 batches require a statement');sql.exec('BEGIN');try{const rs=[];for(const s of statements)rs.push(await s.run());sql.exec('COMMIT');return rs;}catch(e){sql.exec('ROLLBACK');throw e;}}},ARCHIVE:{async put(key,buffer,{metadata}){values.set(key,{buffer,metadata});},async delete(key){values.delete(key);},async getWithMetadata(key){const d=!invisible.has(key)&&values.get(key);return {value:d?new Response(d.buffer).body:null,metadata:d?.metadata};}}};
const call=(path,{method='GET',data,token=env.WRITE_TOKEN,headers={}}={})=>worker.fetch(new Request('https://private.local'+path,{method,headers:{Authorization:'Bearer '+token,...headers},...(data!==undefined?{body:typeof data==='string'||data instanceof Uint8Array?data:JSON.stringify(data)}:{})}),env);
assert.equal((await call('/v1/status',{token:''})).status,401);assert.equal((await call('/v1/run',{method:'POST',token:env.READ_TOKEN,data:{}})).status,403);
assert.equal((await call('/v1/manifest')).status,404);
assert.equal((await call('/v1/checks',{method:'POST',data:{runId:'maintenance',checks:[]}})).status,200,'Maintenance with no current-day source checks is a no-op, not an empty D1 batch');
async function upload(text,prefix='snapshots'){const data=new TextEncoder().encode(text),hash=createHash('sha256').update(data).digest('hex'),key=prefix+'/'+hash+'.json.gz';const r=await call('/v1/blob?key='+key,{method:'PUT',data,headers:{'Content-Length':String(data.length),'X-Content-SHA256':hash}});assert.equal(r.status,200);return key;}
let r=await call('/v1/blob?key=raw/'+('a'.repeat(64))+'.gz',{method:'PUT',data:'broken',headers:{'Content-Length':'6','X-Content-SHA256':'a'.repeat(64)}});assert.equal(r.status,400,'Digest is verified before any KV or D1 write');assert.equal(values.size,0);
const firstKey=await upload('first snapshot'),secondKey=await upload('second snapshot');
const release=(id,key,prev)=>({id:id.repeat(64),snapshotKey:key,previousId:prev,rawKeys:[],createdAt:new Date().toISOString()});
assert.equal((await call('/v1/commit',{method:'POST',data:release('a',firstKey,'')})).status,200);
assert.equal((await call('/v1/commit',{method:'POST',data:release('b',secondKey,'wrong')})).status,400);
assert.equal((await call('/v1/commit',{method:'POST',data:release('b',secondKey,'')})).status,409,'Stale writers cannot overwrite a newer release');
assert.equal((await call('/v1/commit',{method:'POST',data:release('b',secondKey,'a'.repeat(64))})).status,200);
r=await call('/v1/snapshot',{token:env.READ_TOKEN});assert.equal(await r.text(),'second snapshot');assert.equal(r.headers.get('Content-Encoding'),null);assert.equal(r.headers.get('X-Drift-Encoding'),'gzip');
invisible.add(secondKey);r=await call('/v1/snapshot');assert.equal(await r.text(),'first snapshot','Previous release is served while new KV content propagates');assert.equal(r.headers.get('X-Drift-Release'),'a'.repeat(64));invisible.clear();
const chain={id:'event-id',publisher:'Producer',version:1,publishedAt:1000,complete:true,hash:'c'.repeat(64)};
await call('/v1/index',{method:'POST',data:{chains:[chain]}});await call('/v1/index',{method:'POST',data:{chains:[chain]}});assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM chains').get().n,1);
const now=new Date().toISOString(),check={source:'umm',checkedAt:now,status:'ok',coverageEnd:now};
await call('/v1/checks',{method:'POST',data:{runId:'test',checks:[check]}});await call('/v1/checks',{method:'POST',data:{runId:'test2',checks:[{...check,status:'failed',error:'network_unavailable'}]}});
const status=await(await call('/v1/status',{token:env.READ_TOKEN})).json();assert.equal(status.sources[0].successful_at,now);assert.equal(status.sources[0].status,'failed');assert.equal(status.active.id,'b'.repeat(64));
assert.equal((await call('/v1/blob?key=raw/../private')).status,400);
const partsKey=await upload('immutable archive parts','seed');let previous='b'.repeat(64);for(let i=0;i<9;i++){const key=await upload('derived cache '+i),id=createHash('sha256').update('release '+i).digest('hex');const d={id,snapshotKey:key,previousId:previous,rawKeys:[],partsKey,createdAt:new Date(Date.now()+(i+1)*1000).toISOString()};assert.equal((await call('/v1/commit',{method:'POST',data:d})).status,200);previous=id;}
const pruned=await(await call('/v1/prune',{method:'POST',data:{}})).json();assert.equal(pruned.removed,2);assert(values.has(partsKey),'Reconstruction parts must survive cache pruning');assert.equal(await(await call('/v1/snapshot')).text(),'derived cache 8');
const historyOne=await upload('historical month one','history'),historyTwo=await upload('historical month corrected','history');
await call('/v1/history-failure',{method:'POST',data:{month:'2025-01'}});assert.equal((await(await call('/v1/history-index')).json()).failures.length,1);
const historyMeta={month:'2025-01',key:historyOne,fetchedAt:new Date(Date.now()-2000).toISOString(),meta:{rawKeys:[],from:1,to:2}};
assert.equal((await call('/v1/history',{method:'POST',data:historyMeta,token:env.READ_TOKEN})).status,403);
assert.equal((await call('/v1/history',{method:'POST',data:historyMeta})).status,200);
assert.equal((await call('/v1/history',{method:'POST',data:{...historyMeta,key:historyTwo,fetchedAt:new Date().toISOString()}})).status,200);
assert.equal((await(await call('/v1/history-index')).json()).failures.length,0);assert.equal(sql.prepare('SELECT count(*) AS n FROM history_revisions').get().n,2,'Corrected month retains prior archive lineage');
assert.equal(await(await call('/v1/history?month=2025-01')).text(),'historical month corrected');
invisible.add(historyTwo);const oldHistory=await call('/v1/history?month=2025-01');assert.equal(oldHistory.headers.get('X-Drift-Stale'),'1');assert.equal(await oldHistory.text(),'historical month one');invisible.clear();
assert.equal((await(await call('/v1/history-index')).json()).months[0].month,'2025-01');
assert(!JSON.stringify(await(await call('/v1/history-index')).json()).includes('rawKeys'),'Browser index remains small as source checksum metadata grows');
assert.deepEqual((await(await call('/v1/history-meta?month=2025-01')).json()).rawKeys,[],'The importer can request full provenance for one month');
assert.equal((await call('/v1/history-meta?month=invalid')).status,400);
sql.prepare('INSERT INTO objects VALUES (?,?,?)').run('budget',800000001,now);const data=new TextEncoder().encode('budget test'),hash=createHash('sha256').update(data).digest('hex');r=await call('/v1/blob?key=raw/'+hash+'.gz',{method:'PUT',data,headers:{'Content-Length':String(data.length),'X-Content-SHA256':hash}});assert.equal(r.status,507,'Storage budget stops new writes');sql.prepare('DELETE FROM objects WHERE key=?').run('budget');sql.prepare('UPDATE write_quotas SET writes=500 WHERE day=?').run(new Date().toISOString().slice(0,10));r=await call('/v1/blob?key=raw/'+hash+'.gz',{method:'PUT',data,headers:{'Content-Length':String(data.length),'X-Content-SHA256':hash}});assert.equal(r.status,429,'Daily write budget stops new immutable objects');
// Exhaustion blocks new data, while reads and duplicate uploads remain usable.
const exhausted=await(await call('/v1/status',{token:env.READ_TOKEN})).json();assert.equal(exhausted.kvWrites.used,500);assert.equal(exhausted.kvWrites.limit,500);assert.equal(exhausted.kvWrites.scope,'driftkollen');assert.equal(Date.parse(exhausted.kvWrites.resetAt)-Date.parse(exhausted.kvWrites.day+'T00:00:00Z'),86400000);
assert.equal(await upload('first snapshot'),firstKey);assert.equal((await(await call('/v1/status')).json()).kvWrites.used,500,'Reusing an immutable object consumes no KV write budget');assert.equal((await call('/v1/snapshot',{token:env.READ_TOKEN})).status,200);
sql.prepare('UPDATE write_quotas SET day=?').run('2000-01-01');await upload('after UTC reset','raw');assert.equal((await(await call('/v1/status')).json()).kvWrites.used,1,'A new UTC day starts with an independent budget');
console.log('Data service: SQL schema, auth separation, checksums, immutable uploads, atomic release conflicts, KV propagation fallback, idempotent indexes, source failure retention and storage budget passed.');
