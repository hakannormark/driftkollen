const AREAS=['10Y1001A1001A44P','10Y1001A1001A45N','10Y1001A1001A46L','10Y1001A1001A47J'];
const HEADERS={'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://api.open-meteo.com; object-src 'none'; frame-ancestors 'self'; base-uri 'none'",'Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
let dataBytes;
async function proxy(kind,request,ctx){
 const url=new URL(kind==='latest'?'https://ummapi.nordpoolgroup.com/messages':'https://api.opendata.esett.com/EXP16/Aggregate');
 const now=new Date();
 for(const a of AREAS)url.searchParams.append(kind==='latest'?'areas':'mba',a);
 if(kind==='latest'){url.searchParams.set('messageTypes','1');url.searchParams.set('includeOutdated','true');url.searchParams.set('limit','1000');url.searchParams.set('publicationStartDate',new Date(now-31*86400000).toISOString())}
 else{url.searchParams.set('resolution','day');url.searchParams.set('start',new Date(now-45*86400000).toISOString());url.searchParams.set('end',now.toISOString())}
 const cache=globalThis.caches?.default,cacheKey=new Request(new URL('/internal-cache/'+kind,request.url));let cached=cache?await cache.match(cacheKey):null;if(cached)return cached;
 try{const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)});if(!response.ok)return Response.json({error:'Upstream unavailable',source:kind,status:response.status},{status:503,headers:HEADERS});const text=await response.text();JSON.parse(text);let result=new Response(text,{headers:{...HEADERS,'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age=900'}});if(cache&&ctx)ctx.waitUntil(cache.put(cacheKey,result.clone()));return result}catch{return Response.json({error:'Source did not return valid data',source:kind},{status:503,headers:HEADERS})}
}
export default {async fetch(request,env,ctx){const url=new URL(request.url);if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405,headers:{...HEADERS,Allow:'GET, HEAD'}});let response;if(url.pathname==='/api/collection-status')return Response.json(await persistentStatus(env),{headers:{...HEADERS,'Cache-Control':'no-store'}});if(url.pathname.startsWith('/api/live/')){const r=await liveEndpoint(url.pathname.slice('/api/live/'.length),env,request,ctx,LIVE_BASELINE,LIVE_INITIAL);return new Response(request.method==='HEAD'?null:r.body,{status:r.status,headers:{...HEADERS,...Object.fromEntries(r.headers)}})}if(url.pathname==='/api/snapshot'){
 const saved=await persistentSnapshot(env,request,ctx);if(saved){const h=new Headers(saved.headers);for(const [k,v]of Object.entries(HEADERS))h.set(k,v);h.set('Cache-Control','no-cache');return new Response(request.method==='HEAD'?null:saved.body,{status:saved.status,headers:h});}
 if(!dataBytes){const binary=atob(SNAPSHOT);dataBytes=Uint8Array.from(binary,c=>c.charCodeAt(0))}
 // Return decoded JSON. The hosting gateway owns HTTP content encoding and may
 // rewrite Content-Encoding; sending gzip bytes here can expose them to res.json().
 const body=request.method==='HEAD'?null:new Blob([dataBytes]).stream().pipeThrough(new DecompressionStream('gzip'));
 response=new Response(body,{headers:{...HEADERS,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-cache','X-Drift-Storage':'embedded'}})
 }else if(url.pathname==='/api/latest'||url.pathname==='/api/production')response=await proxy(url.pathname.split('/').at(-1),request,ctx);
 else if(ROUTES[url.pathname]){const [type,body]=ROUTES[url.pathname];response=new Response(request.method==='HEAD'?null:body,{headers:{...HEADERS,'Content-Type':type,'Cache-Control':url.pathname==='/'?'no-cache':'public, max-age=300'}})}
 else response=new Response('Sidan finns inte',{status:404,headers:HEADERS});return response}};
