export const DAILY_WRITE_LIMIT=500;
export const WORK_CLASSES=['live','umm','production','maintenance','history'];

export function dailyTarget(now=new Date()){
 const target=new Date(now);target.setUTCHours(3,43,0,0);
 if(now<target)target.setUTCDate(target.getUTCDate()-1);
 return target.toISOString();
}

export function writeBudget({used=0,sources=[],now=new Date(),workClass='maintenance'}={}){
 const day=now.toISOString().slice(0,10),resetAt=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString();
 const hours=Math.ceil((Date.parse(resetAt)-now.getTime())/3600000);
 const dailyDue=!['esett','entsoe'].every(name=>sources.some(s=>s.source===name&&s.successful_at&&Date.parse(s.successful_at)>=Date.parse(dailyTarget(now))));
 const protectedWrites={live:workClass==='live'?0:9*hours,
  umm:['live','umm'].includes(workClass)?0:Math.max(4,2*hours),
  production:['live','production'].includes(workClass)||!dailyDue?0:150};
 const reserved=Object.values(protectedWrites).reduce((a,b)=>a+b,0),ceiling=Math.max(0,DAILY_WRITE_LIMIT-reserved);
 return {day,used,limit:DAILY_WRITE_LIMIT,resetAt,scope:'driftkollen',workClass,protectedWrites,reserved,ceiling,available:Math.max(0,ceiling-used),dailyDue};
}

export async function readBudget(env,workClass='maintenance',now=new Date()){
 const [quota,sources]=await Promise.all([
  env.DB.prepare('SELECT writes FROM write_quotas WHERE day=?').bind(now.toISOString().slice(0,10)).first(),
  env.DB.prepare('SELECT source,successful_at FROM source_status').all()
 ]);
 return writeBudget({used:quota?.writes||0,sources:sources.results,now,workClass});
}

// The cron only dispatches a repository-bound workflow. Imports stay in Linux,
// rather than running heavy source parsing inside a short-lived Worker.
export async function dispatchCollection(env,{now=Date.now(),fetcher=fetch}={}){
 if(!env.GITHUB_DISPATCH_TOKEN)return {status:'not_configured'};
 const last=await env.DB.prepare("SELECT value FROM state WHERE key='scheduler:last-attempt'").first();
 if(last&&now-Number(last.value)<40*60000)return {status:'recent_dispatch'};
 const recent=await env.DB.prepare("SELECT started_at FROM runs WHERE kind='live' ORDER BY started_at DESC LIMIT 1").first();
 if(recent&&now-Date.parse(recent.started_at)<40*60000)return {status:'recent_collection'};
 const claim=await env.DB.prepare("INSERT INTO state(key,value) VALUES ('scheduler:last-attempt',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(state.value AS INTEGER)<?").bind(String(now),now-40*60000).run();
 if(!claim.meta.changes)return {status:'recent_dispatch'};
 let result;
 try{
  const response=await fetcher('https://api.github.com/repos/hakannormark/driftkollen/actions/workflows/collect.yml/dispatches',{
   method:'POST',headers:{Authorization:'Bearer '+env.GITHUB_DISPATCH_TOKEN,'User-Agent':'Driftkollen-scheduler','Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},
   body:JSON.stringify({ref:'main',inputs:{kind:'hourly'}}),redirect:'manual',signal:AbortSignal.timeout(15000)
  });
  result={status:response.status===204?'dispatched':'failed',checkedAt:new Date(now).toISOString(),...(response.status!==204?{httpStatus:response.status}:{})};
 }catch(e){result={status:'failed',checkedAt:new Date(now).toISOString(),reason:e.name==='TimeoutError'?'dispatch_timeout':'dispatch_unavailable'};}
 await env.DB.prepare("INSERT INTO state(key,value) VALUES ('scheduler:status',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(result)).run();
 return result;
}
