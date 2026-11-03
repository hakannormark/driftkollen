import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../',import.meta.url));
const run=(cmd,args)=>{const r=spawnSync(cmd,args,{cwd,stdio:'inherit'});if(r.error)throw r.error;if(r.status!==0)process.exit(r.status||1);};
for(const test of ['analytics','forecast-summary','incident-bars','production','unit-production','production-breakdown','reactor-year','reactor-production','capacity','method','live-map','live-prices','live-chart','live-scope','solar','live'])run(process.execPath,[`scripts/test-${test}.mjs`]);
run('python3',['-m','unittest','discover','-s','scripts','-p','test_entsoe.py']);
run('bash',['scripts/build.sh']);
run(process.execPath,['scripts/test-worker.mjs']);
run(process.execPath,['scripts/validate-artifact.mjs']);
