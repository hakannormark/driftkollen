import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {writeBudget,dailyTarget,dispatchCollection} from '../cloudflare/collection-policy.mjs';
import worker from '../cloudflare/data-worker.mjs';

const now=new Date('2026-11-05T08:00:00Z'),sources=['entsoe','esett'].map(source=>({source,successful_at:'2026-11-05T04:00:00Z'}));
assert.equal(dailyTarget(new Date('2026-11-05T03:42:00Z')),'2026-11-04T03:43:00.000Z');
assert.equal(dailyTarget(new Date('2026-11-05T03:43:00Z')),'2026-11-05T03:43:00.000Z');
const budget=writeBudget({now,sources,used:100,workClass:'history'});
assert.equal(budget.protectedWrites.live,144);assert.equal(budget.protectedWrites.umm,32);assert.equal(budget.protectedWrites.production,0);assert.equal(budget.available,224);
const overdue=writeBudget({now,used:100,workClass:'history'});assert.equal(overdue.available,74,'Overdue daily production reserves 150 writes ahead of old history');
assert.equal(writeBudget({now,used:499,workClass:'live'}).available,1);
assert.equal(writeBudget({now,used:500,workClass:'live'}).available,0);
assert.equal(writeBudget({now:new Date('2026-11-06T00:00Z'),workClass:'history'}).protectedWrites.live,216);
assert.equal(writeBudget({now:new Date('2026-11-05T23:59Z'),workClass:'history'}).protectedWrites.live,9,'The reserve never opens completely before midnight');
assert.equal(writeBudget({now,workClass:'production'}).protectedWrites.production,0,'Production may spend its own reservation');

const sql=new DatabaseSync(':memory:');for(const f of fs.readdirSync(new URL('../cloudflare/migrations/',import.meta.url)).sort())sql.exec(fs.readFileSync(new URL('../cloudflare/migrations/'+f,import.meta.url),'utf8'));
class Statement{constructor(q){this.q=q;this.args=[];}bind(...a){this.args=a;return this;}async first(){return sql.prepare(this.q).all(...this.args)[0]||null;}async all(){return {results:sql.prepare(this.q).all(...this.args)};}async run(){return {meta:{changes:Number(sql.prepare(this.q).run(...this.args).changes)}};}}
const objects=new Map(),env={READ_TOKEN:'r'.repeat(43),WRITE_TOKEN:'w'.repeat(43),GITHUB_DISPATCH_TOKEN:'fake-github-secret',DB:{prepare:q=>new Statement(q),async batch(ss){return Promise.all(ss.map(s=>s.run()));}},ARCHIVE:{async put(k,b,{metadata}){objects.set(k,{b,metadata});},async getWithMetadata(k){const d=objects.get(k);return {value:d?new Response(d.b).body:null,metadata:d?.metadata};}}};
const call=async(path,data,token=env.WRITE_TOKEN,headers={})=>worker.fetch(new Request('https://data.test'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+token,...headers},...(data?{body:JSON.stringify(data)}:{})}),env);
const lease=owner=>call('/v1/lease',{owner,action:'acquire'}).then(r=>r.json());
assert.equal((await lease('one')).acquired,true);assert.equal((await lease('two')).acquired,false);
await call('/v1/lease',{owner:'two',action:'release'});assert.equal((await lease('two')).acquired,false,'Another runner cannot release the active lease');
await call('/v1/lease',{owner:'one',action:'release'});assert.equal((await lease('two')).acquired,true);
const task={id:'2026-11-01.umm-audit',kind:'umm-audit',cycle:'2026-11-01',status:'pending'};
await call('/v1/maintenance',task);await call('/v1/maintenance',{...task,status:'deferred',retryAfter:'2026-11-05T23:00Z'});await call('/v1/maintenance',task);
assert.equal((await(await call('/v1/maintenance')).json()).tasks[0].status,'deferred','Re-enqueuing never destroys a persisted checkpoint');
await call('/v1/maintenance',{...task,status:'succeeded'});await call('/v1/maintenance',task);assert.equal((await(await call('/v1/maintenance')).json()).tasks.length,0,'A completed weekly task is not repeated');
assert.equal((await call('/v1/maintenance',task,env.READ_TOKEN)).status,403);
const actualBudget=await(await call('/v1/budget?class=history')).json();sql.prepare('INSERT INTO write_quotas(day,writes) VALUES (?,?)').run(actualBudget.day,actualBudget.ceiling);
async function upload(text,workClass){const b=new TextEncoder().encode(text),hash=createHash('sha256').update(b).digest('hex');return worker.fetch(new Request('https://data.test/v1/blob?key=raw/'+hash+'.gz',{method:'PUT',headers:{Authorization:'Bearer '+env.WRITE_TOKEN,'Content-Length':String(b.length),'X-Content-SHA256':hash,'X-Drift-Work-Class':workClass},body:b}),env);}
assert.equal((await upload('old history','history')).status,429,'History is stopped before consuming live reservations');
assert.equal((await upload('current live','live')).status,200,'Live can continue after the history budget is exhausted');
assert.equal((await call('/v1/snapshot')).status,404,'No partial history upload can publish a fabricated release');
let calls=0;const fetcher=async(url,options)=>{calls++;assert.equal(url,'https://api.github.com/repos/hakannormark/driftkollen/actions/workflows/collect.yml/dispatches');assert.equal(options.redirect,'manual','Workers only accepts manual/follow redirect modes');assert.equal(options.headers.Authorization,'Bearer fake-github-secret');assert.equal(JSON.parse(options.body).inputs.kind,'hourly');return new Response(null,{status:204});};
assert.equal((await dispatchCollection(env,{now:now.getTime(),fetcher})).status,'dispatched');assert.equal((await dispatchCollection(env,{now:now.getTime()+60000,fetcher})).status,'recent_dispatch');assert.equal(calls,1,'Independent triggers do not enqueue duplicate workflows');
sql.prepare('DELETE FROM state WHERE key=?').run('scheduler:last-attempt');sql.prepare('INSERT INTO runs VALUES (?,?,?,?,?,?)').run('new-live','live',now.toISOString(),now.toISOString(),'succeeded','{}');
assert.equal((await dispatchCollection(env,{now:now.getTime()+60000,fetcher})).status,'recent_collection');assert.equal(calls,1);
const status=await(await call('/v1/status')).json();assert(status.history);assert(status.maintenance);assert(status.scheduler);assert(!JSON.stringify(status).includes('fake-github-secret'));
console.log('Collection policy: priority reservations, UTC resets, cross-runner lease, resumable weekly checkpoints and independent dispatch deduplication passed.');
