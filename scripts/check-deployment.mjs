// Credentials are accepted only through hidden stdin and never persisted or logged.
process.stdin.setEncoding('utf8');
if(process.stdin.isTTY)process.stdin.setRawMode(true);
console.log('Ready for verification JSON on stdin (input is hidden).');
const input=await new Promise((resolve,reject)=>{let buffer='';const read=chunk=>{buffer+=chunk;if(buffer.includes('\n')){process.stdin.off('data',read);process.stdin.pause();if(process.stdin.isTTY)process.stdin.setRawMode(false);try{resolve(JSON.parse(buffer.trim()))}catch{reject(new Error('Invalid verification input'))}}};process.stdin.on('data',read);process.stdin.resume()});
try{
 const headers={Accept:'application/json'};
 if(input.token)headers['OAI-Sites-Authorization']=input.token;
 const response=await fetch(new URL('/api/snapshot?verification='+Date.now(),input.url),{headers,redirect:'manual',signal:AbortSignal.timeout(45000)});
 if(response.status!==200)throw new Error('HTTP '+response.status);
 const data=await response.json();
 if(data.meta?.versionCount!==29979||data.threads?.length!==10949)throw new Error('Unexpected dataset');
 console.log(JSON.stringify({status:response.status,jsonParsed:true,versionCount:data.meta.versionCount,threadCount:data.threads.length,url:input.url}));
}catch(e){console.error('Verification failed:',e.message);process.exitCode=1}
