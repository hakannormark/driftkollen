#!/usr/bin/env node
// Lossless cold archive. Requires Node 22+, gh CLI and explicit machine credentials.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {seal,digest} from '../cloudflare/cold-archive.mjs';
const base=process.env.DRIFT_DATA_URL,token=process.env.DRIFT_WRITE_TOKEN,secret=process.env.COLD_ARCHIVE_KEY;
if(!base?.startsWith('https://')||!token||!/^[a-f0-9]{64}$/.test(secret||''))throw Error('archive_configuration_missing');
const repo='hakannormark/driftkollen',day=new Date().toISOString().slice(0,10),tag='archive-'+day;
const target=500000000,threshold=650000000,maxObjects=300,owner='archive-'+(process.env.GITHUB_RUN_ID||crypto.randomUUID());
const deadline=Date.now()+15*60000;
const gh=args=>execFileSync('gh',[...args,'--repo',repo],{stdio:['ignore','pipe','pipe'],timeout:60000}).toString().trim();
async function request(route,data){
 for(let attempt=0;attempt<3;attempt++){
  const r=await fetch(base+route,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+token,'User-Agent':'Driftkollen/1.0',...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(60000)});
  if(r.ok)return r;
  if(r.status<500||attempt===2){let code;try{code=(await r.json()).error;}catch{}throw Error(/^[a-z_]+$/.test(code||'')?code:'archive_request_failed');}
  await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));
 }
}
const json=async(route,data)=>(await request(route,data)).json();
async function upload(file,bytes){
 await fs.writeFile(file,bytes,{mode:0o600});gh(['release','upload',tag,file]);
 return 'https://github.com/'+repo+'/releases/download/'+tag+'/'+path.basename(file);
}
let locked=false,dir;
try{
 // Check old cold originals even on days when no space needs freeing.
 let checked=0;for(let i=0;i<3;i++)checked+=(await json('/v1/archive/verify',{})).checked;
 console.log(JSON.stringify({archive:'existing_copies_verified',checked}));
 const status=await json('/v1/status');
 if(status.archive.bytes<threshold&&!process.argv.includes('--force')){console.log(JSON.stringify({archive:'not_needed',hotBytes:status.archive.bytes,threshold}));process.exit(0);}
 locked=(await json('/v1/lease',{owner,action:'acquire'})).acquired;
 if(!locked){console.log('Archive deferred: collector is running.');process.exit(0);}
 dir=await fs.mkdtemp(path.join(os.tmpdir(),'driftkollen-archive-'));
 let releaseExists=false;try{gh(['release','view',tag]);releaseExists=true;}catch{}
 if(!releaseExists)gh(['release','create',tag,'--target','main','--latest=false','--title','Encrypted data archive '+day,'--notes','Lossless encrypted originals for Driftkollen. AES-256-GCM; original identities and restore locations remain in D1. No keys or unencrypted source responses are published. See docs/COLD-ARCHIVE.md.']);
 const {objects}=await json('/v1/archive/candidates');let hot=status.archive.bytes,moved=0;
 for(let offset=0;offset<Math.min(objects.length,maxObjects)&&hot>target;offset+=10){
  if(Date.now()>deadline)break;
  if(!(await json('/v1/lease',{owner,action:'acquire'})).acquired)throw Error('collector_lease_lost');
  const batch=[];
  for(const item of objects.slice(offset,Math.min(offset+10,maxObjects))){
   if(hot-batch.reduce((n,x)=>n+x.bytes,0)<=target)break;
   if(item.url){batch.push(item);continue;}
   const plain=await(await request('/v1/blob?key='+encodeURIComponent(item.key))).arrayBuffer();
   if(plain.byteLength!==item.bytes||!item.key.includes(await digest(plain)))throw Error('source_checksum_mismatch');
   const cipher=await seal(secret,item.key,plain),file=path.join(dir,'object-'+await digest(cipher)+'.bin');
   const url=await upload(file,cipher);await fs.unlink(file);batch.push({...item,url});
  }
  if(!batch.length)break;
  // Durable encrypted restore index must be uploaded before any original leaves KV.
  const manifest={format:1,createdAt:new Date().toISOString(),objects:batch};
  const encoded=new TextEncoder().encode(JSON.stringify(manifest)),manifestKey='manifest/'+await digest(encoded);
  const sealed=await seal(secret,manifestKey,encoded),file=path.join(dir,'index-'+manifestKey.slice(9)+'-'+await digest(sealed)+'.bin');
  await upload(file,sealed);await fs.unlink(file);
  for(const item of batch){
   await json('/v1/archive/move',{owner,key:item.key,url:item.url});
   // Verify the ordinary authenticated read path after eviction, not just the backup.
   const restored=await(await request('/v1/blob?key='+encodeURIComponent(item.key))).arrayBuffer();
   if(restored.byteLength!==item.bytes||!item.key.includes(await digest(restored)))throw Error('restore_checksum_mismatch');
   hot-=item.bytes;moved++;console.log(JSON.stringify({archive:'verified_and_moved',objects:moved,hotBytes:hot}));
  }
 }
 const final=await json('/v1/status');console.log(JSON.stringify({archive:'completed',moved,hotBytes:final.archive.bytes,cold:final.archive.cold}));
 if(final.archive.bytes>=780000000)throw Error('archive_headroom_insufficient');
}catch(error){
 // Never print upstream URLs/response bodies or subprocess arguments with secrets.
 console.error('Cold archive failed:',/^[a-z_]+$/.test(error.message)?error.message:'archive_operation_failed');process.exitCode=1;
}finally{
 if(locked)try{await json('/v1/lease',{owner,action:'release'});}catch{console.error('Lease release failed; it expires automatically.');}
 if(dir)await fs.rm(dir,{recursive:true,force:true});
}
