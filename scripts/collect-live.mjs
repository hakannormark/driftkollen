import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {fetchLivePart,livePartScore,mergeOperatorReadings} from '../worker/live-data.mjs';
import {readOperatorHtml} from './operator-html.mjs';
const base=process.env.DRIFT_DATA_URL,token=(process.env.DRIFT_WRITE_TOKEN||'').trim(),entsoe=(process.env.ENTSOE_TOKEN||'').trim();
if(base!=='https://driftkollen-data.hakan-normark.workers.dev'||!token||!entsoe)throw Error('Collector credentials are not configured');
const id=(process.env.GITHUB_RUN_ID||crypto.randomUUID())+'-'+(process.env.GITHUB_RUN_ATTEMPT||'1')+'-live',startedAt=new Date().toISOString();
async function api(path,data,method='POST',extra={}){const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'User-Agent':'Driftkollen/1.0','X-Drift-Work-Class':'live',...(data?{'Content-Type':'application/json'}:{}),...extra},...(data?{body:data instanceof Uint8Array?data:JSON.stringify(data)}:{}),redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('storage_request_failed');return r;}
const run={id,kind:'live',startedAt,status:'running'};await api('/v1/run',run);
const tasks=[...['all','SE1','SE2','SE3','SE4'].map(area=>['system',area]),['flows','all'],['prices','all'],['solar','all'],['operators','all']];
let succeeded=0;const failures=[],partial=[],failureReasons={};
for(let i=0;i<tasks.length;i+=3){await Promise.all(tasks.slice(i,i+3).map(async([kind,area])=>{try{
 let data=await fetchLivePart(kind,{ENTSOE_TOKEN:entsoe},{area,operatorReader:readOperatorHtml});const now=Date.now()/1000;
 if(data.status==='unavailable'||kind==='system'&&!data.rows?.some(r=>r.total!==null&&r.load!==null&&r.end>now-7200)||kind==='solar'&&!data.areas?.length)throw Error('invalid_live_source');
 try{const old=await api('/v1/live?part='+encodeURIComponent(kind+':'+area),null,'GET');const previous=JSON.parse(zlib.gunzipSync(Buffer.from(await old.arrayBuffer())));if(kind==='operators')data=mergeOperatorReadings(previous,data,{now});else if(livePartScore(kind,previous,now)>livePartScore(kind,data,now))throw Error('coverage_regression');}catch(e){if(e.message==='coverage_regression')throw e;}
 if(kind==='operators'){data=mergeOperatorReadings(null,data,{now});if(data.status==='unavailable')throw Error('invalid_live_source');}
 const serialized=JSON.stringify(data);if(serialized.includes(entsoe)||serialized.includes(token))throw Error('credential_in_source_response');const buffer=zlib.gzipSync(serialized,{mtime:0}),hash=crypto.createHash('sha256').update(buffer).digest('hex'),key='live/'+hash+'.json.gz';
 await api('/v1/blob?key='+key,buffer,'PUT',{'Content-Type':'application/octet-stream','Content-Length':String(buffer.length),'X-Content-SHA256':hash});
 await api('/v1/live',{part:kind+':'+area,key,fetchedAt:data.fetchedAt,runId:id});succeeded++;if(data.status==='partial')partial.push(kind+':'+area);
 }catch(e){const part=kind+':'+area;failures.push(part);failureReasons[part]=['invalid_live_source','coverage_regression','source_rejected','source_access_denied','source_rate_limit','conflicting_series','unsupported_series','invalid_document','storage_request_failed'].includes(e.message)?e.message:'source_unavailable';}}));}
await api('/v1/checks',{runId:id,checks:[{source:'live',checkedAt:new Date().toISOString(),status:failures.length||partial.length?'partial':'ok',...(failures.length||partial.length?{error:'some_live_sources_unavailable'}:{})}]});
await api('/v1/run',{...run,status:failures.length||partial.length?'partial':'succeeded',finishedAt:new Date().toISOString(),summary:{succeeded,unavailable:failures,partial,failureReasons}});
console.log(JSON.stringify({succeeded,unavailable:failures,partial,failureReasons}));if(!succeeded)process.exitCode=1;
