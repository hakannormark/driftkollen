import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeEvents,selectEvents,summarize} from '../web/analytics.mjs';
const now=1e9;
function chain(hours,extra={}){const first={v:1,pub:0,start:1,end:1000},last={v:2,pub:1,start:1,end:1000+hours*3600};return {id:String(hours),first,last,versions:[first,last],complete:true,cancelled:false,start:last.start,end:last.end,...extra}}
let s=summarize([chain(-12),chain(0),chain(1),chain(24),chain(168),chain(720),chain(2400)],{now,tolerance:1});
assert.equal(s.extended,4);assert.equal(s.meanExtension,828);assert.equal(s.medianExtension,444);assert.equal(s.maxExtension,2400);assert.equal(s.overWeek,2);assert.equal(s.overMonth,1);
assert.deepEqual(s.shiftDistribution.map(b=>b.count),[1,2,1,1,1,1],'Each boundary belongs to one bin only; tolerance applies symmetrically');
assert.equal(s.shiftDistribution.reduce((n,b)=>n+b.count,0),s.eligible);
s=summarize([chain(24),chain(24),chain(2400),chain(-200),chain(0)],{now});assert.equal(s.meanExtension,816,'Earlier or unchanged chains must not dilute the conditional mean');assert.equal(s.medianExtension,24,'Large outlier separates mean from median');
const excluded=[chain(2400,{cancelled:true}),chain(2400,{complete:false}),chain(2400,{end:now+1000}),chain(2400,{start:now+1,end:now+10000})];
s=summarize([chain(24),...excluded],{now});assert.equal(s.meanExtension,24);assert.equal(s.eligible,1);assert.equal(s.cancelled,1);assert.deepEqual(s.excluded,{ongoing:1,future:1,incomplete:1,noBaseline:0});assert.equal(s.count,s.eligible+Object.values(s.excluded).reduce((a,b)=>a+b,0));
const late=chain(24);late.first.pub=100;late.last.pub=200;s=summarize([late],{now,baseline:'prestart'});assert.equal(s.excluded.noBaseline,1);
for(const events of [[],[chain(0)],[chain(-12)],excluded]){s=summarize(events,{now});assert.equal(s.meanExtension,null);assert.equal(s.medianExtension,null);assert.equal(s.maxExtension,null);assert.equal(s.overWeek,0);assert.equal(s.overMonth,0)}
for(const tolerance of [0,1,24,48,168]){s=summarize([-240,-1,0,.5,1,24,25,48,168,169,720,721,2400].map(h=>chain(h)),{now,tolerance});assert.equal(s.shiftDistribution.reduce((n,b)=>n+b.count,0),s.eligible);assert.equal(s.shiftDistribution.filter(b=>b.kind==='later').reduce((n,b)=>n+b.count,0),s.extended)}
const data=JSON.parse(fs.readFileSync(new URL('../data/snapshot.json',import.meta.url))),events=makeEvents(data),f={fuel:'nuclear',from:Date.parse('2025-12-31T23:00:00Z')/1000,to:Date.parse(data.meta.generatedAt)/1000,now:Date.parse(data.meta.generatedAt)/1000,tolerance:1,baseline:'first'};
s=summarize(selectEvents(events,f),f);assert.equal(s.eligible,40);assert.equal(s.extended,19);assert.equal(s.medianExtension,28);assert(Math.abs(s.meanExtension/24-9.9861111111)<.001);assert(Math.abs(s.maxExtension/24-100)<.001);assert.equal(s.overWeek,4);assert.equal(s.overMonth,2);assert.equal(s.excluded.ongoing,3);assert.equal(s.shiftDistribution.reduce((n,b)=>n+b.count,0),40);
console.log('Prognosmått: medel, median, extremvärde, gränser, nämnare, undantag och verkligt 2026-urval godkända.');
