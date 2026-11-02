import fs from 'node:fs';import zlib from 'node:zlib';import crypto from 'node:crypto';
const root=new URL('../',import.meta.url),read=p=>fs.readFileSync(new URL(p,root),'utf8');
const routes={'/':['text/html; charset=utf-8',read('web/index.html')],'/style.css':['text/css; charset=utf-8',read('web/style.css')],'/app.mjs':['application/javascript; charset=utf-8',read('web/app.mjs')],'/analytics.mjs':['application/javascript; charset=utf-8',read('web/analytics.mjs')]};
const version=crypto.createHash('sha256').update(Object.values(routes).map(x=>x[1]).join('')+read('data/audit.json')+read('worker/runtime.mjs')).digest('hex').slice(0,12);
routes['/'][1]=routes['/'][1].replace('/style.css','/style.css?v='+version).replace('/app.mjs','/app.mjs?v='+version);
routes['/app.mjs'][1]=routes['/app.mjs'][1].replace("from '/analytics.mjs'","from '/analytics.mjs?v="+version+"'").replace("fetch('/api/snapshot')","fetch('/api/snapshot?v="+version+"',{cache:'no-cache'})");
const data=zlib.gzipSync(read('data/snapshot.json'),{level:9}).toString('base64');
const source=`// Generated from web/ and data/snapshot.json by scripts/generate-worker.mjs.\nconst ROUTES=${JSON.stringify(routes)};\nconst SNAPSHOT=${JSON.stringify(data)};\n`+read('worker/runtime.mjs');
fs.writeFileSync(new URL('worker/index.js',root),source);console.log('Worker generated:',Math.round(source.length/1024)+' KB');
