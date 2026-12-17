// Encrypted originals in this repository's release assets; no credentials in URLs.
export const archiveURL=url=>typeof url==='string'&&/^https:\/\/github\.com\/hakannormark\/driftkollen\/releases\/download\/archive-20\d\d-\d\d-\d\d\/object-[a-f0-9]{64}\.bin$/.test(url);
export const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
async function cipherKey(secret){
 if(!/^[a-f0-9]{64}$/.test(secret||''))throw Error('archive_key_not_configured');
 return crypto.subtle.importKey('raw',Uint8Array.from(secret.match(/../g),v=>parseInt(v,16)),{name:'AES-GCM'},false,['encrypt','decrypt']);
}
export async function seal(secret,key,bytes){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(key)},await cipherKey(secret),bytes);
 const result=new Uint8Array(16+cipher.byteLength);result.set(new TextEncoder().encode('DKA1'));result.set(iv,4);result.set(new Uint8Array(cipher),16);return result;
}
export async function open(secret,key,bytes){
 const b=new Uint8Array(bytes);if(b.length<33||new TextDecoder().decode(b.slice(0,4))!=='DKA1')throw Error('invalid_archive_format');
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(4,16),additionalData:new TextEncoder().encode(key)},await cipherKey(secret),b.slice(16));
 if(!key.includes(await digest(plain)))throw Error('archive_checksum_mismatch');return plain;
}
export async function retrieve(env,key,url,fetcher=fetch){
 if(!archiveURL(url))throw Error('invalid_archive_url');
 const response=await fetcher(url,{redirect:'follow',signal:AbortSignal.timeout(30000)});
 if(!response.ok||Number(response.headers.get('Content-Length'))>8000032)throw Error('archive_unavailable');
 const bytes=await response.arrayBuffer();if(bytes.byteLength>8000032||!url.endsWith('object-'+await digest(bytes)+'.bin'))throw Error('archive_checksum_mismatch');
 return open(env.COLD_ARCHIVE_KEY,key,bytes);
}
export async function reserveDelete(env){
 const day=new Date().toISOString().slice(0,10);
 await env.DB.prepare('INSERT OR IGNORE INTO delete_quotas(day,deletes) VALUES (?,0)').bind(day).run();
 const r=await env.DB.prepare('UPDATE delete_quotas SET deletes=deletes+1 WHERE day=? AND deletes<500').bind(day).run();return r.meta.changes===1;
}
export async function archiveCandidates(env){
 // Keep current live heads and every materialized/normalized UI dataset in KV.
 // Seven days of original responses remain hot; cold originals remain readable.
 return (await env.DB.prepare("SELECT o.key,o.bytes,o.created_at,a.url FROM objects o LEFT JOIN object_archives a ON a.key=o.key WHERE (o.key LIKE 'raw/%' OR o.key LIKE 'live/%') AND o.created_at<? AND a.evicted_at IS NULL AND o.key NOT IN (SELECT object_key FROM live_heads) ORDER BY o.bytes DESC LIMIT 400").bind(new Date(Date.now()-7*86400000).toISOString()).all()).results;
}
export async function moveOriginal(env,d){
 const lease=await env.DB.prepare('SELECT owner,expires_at FROM collector_lease WHERE id=1').first();
 if(!lease||lease.owner!==d.owner||lease.expires_at<Date.now())return {error:'collector_lease_required',status:409};
 if(!archiveURL(d.url)||typeof d.key!=='string')return {error:'invalid_archive',status:400};
 const row=await env.DB.prepare('SELECT o.*,a.url,a.evicted_at FROM objects o LEFT JOIN object_archives a ON a.key=o.key WHERE o.key=?').bind(d.key).first();
 if(!row||!/^raw\/|^live\//.test(d.key)||Date.parse(row.created_at)>Date.now()-7*86400000)return {error:'not_archive_candidate',status:400};
 if(row.url&&row.url!==d.url)return {error:'archive_conflict',status:409};
 if(row.evicted_at)return {ok:true,existing:true};
 if(await env.DB.prepare('SELECT part FROM live_heads WHERE object_key=?').bind(d.key).first())return {error:'active_object',status:409};
 // Read back, authenticate, decrypt and verify the complete original BEFORE eviction.
 const bytes=await retrieve(env,d.key,d.url);if(bytes.byteLength!==row.bytes)throw Error('archive_size_mismatch');
 await env.DB.prepare('INSERT OR IGNORE INTO object_archives(key,url,verified_at) VALUES (?,?,?)').bind(d.key,d.url,new Date().toISOString()).run();
 if(!await reserveDelete(env))return {error:'daily_delete_budget_reached',status:429};
 await env.ARCHIVE.delete(d.key);
 // If this write fails after deletion, the registered location still serves reads;
 // retry is safe and the counter overestimates usage until it succeeds.
 await env.DB.prepare('UPDATE object_archives SET evicted_at=? WHERE key=? AND evicted_at IS NULL').bind(new Date().toISOString(),d.key).run();
 return {ok:true,bytes:row.bytes};
}
