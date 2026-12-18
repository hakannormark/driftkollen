// The public HTML endpoint rejects Node's fetch request, but accepts a normal
// HTTPS page request. Use a fixed URL, an honest User-Agent and no redirects.
import https from 'node:https';
import {OPERATOR_PAGE} from '../worker/live-data.mjs';
export function readOperatorHtml(url){
 if(url!==OPERATOR_PAGE)return Promise.reject(Error('unsupported_operator_url'));
 return new Promise((resolve,reject)=>{
  const request=https.get(url,{headers:{Accept:'text/html','User-Agent':'Driftkollen/1.0 (+https://github.com/hakannormark/driftkollen)'},timeout:20000},response=>{
   if(response.statusCode!==200){response.resume();reject(Error('operator_page_unavailable'));return;}
   let bytes=0;const chunks=[];
   response.on('data',chunk=>{bytes+=chunk.length;if(bytes>2000000){response.destroy();reject(Error('operator_page_too_large'));}else chunks.push(chunk);});
   response.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));
   response.on('error',()=>reject(Error('operator_page_unavailable')));
  });
  request.on('timeout',()=>request.destroy(Error('operator_page_timeout')));
  request.on('error',()=>reject(Error('operator_page_unavailable')));
 });
}
