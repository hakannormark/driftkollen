import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as analytics from '../web/analytics.mjs';
const DATA=JSON.parse(fs.readFileSync(new URL('../data/snapshot.json',import.meta.url)));DATA.unitProduction=JSON.parse(fs.readFileSync(new URL('../data/unit-production.json',import.meta.url)));
const EVENTS=analytics.makeEvents(DATA),f={fuel:'nuclear',unit:'',type:'',from:Date.parse('2025-12-31T23:00Z')/1000,to:Date.parse('2026-11-01T23:00Z')/1000,now:Date.parse('2026-11-03T10:00Z')/1000};
const full=analytics.methodAudit(DATA,EVENTS,f),one=analytics.methodAudit(DATA,EVENTS,{...f,unit:'46WPU0000000015W'}),hydro=analytics.methodAudit(DATA,EVENTS,{...f,fuel:'hydro'}),empty=analytics.methodAudit(DATA,EVENTS,{...f,from:0,to:1});
assert.equal(full.plants,10);assert.equal(one.plants,1);assert.equal(hydro.plants,14);assert(one.chains<full.chains);assert(one.days<full.days);assert.equal(empty.days,0);assert.equal(empty.chains,0);
assert.equal(analytics.methodAudit(DATA,EVENTS,{...f,type:'1'}).days,full.days,'Stop type does not filter measured generation');
assert(analytics.methodAudit(DATA,EVENTS,{...f,type:'1'}).chains<full.chains);
// Exercise the actual page renderer without browser infrastructure.
const app=fs.readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8'),method=app.slice(app.indexOf('function method(f){'),app.indexOf('\nfunction render(){'));
const render=new Function('DATA','EVENTS','methodAudit','num','date','panel','historical',method+';return method;')(DATA,EVENTS,analytics.methodAudit,String,String,(title,sub,body)=>title+' '+sub+' '+body,{index:{months:[]}});
const html=render(f),oneHtml=render({...f,unit:'46WPU0000000015W'});
assert.notEqual(html,oneHtml);assert(html.includes('Datatäckning i ditt urval'));assert(oneHtml.includes('Hela databasen'));assert(!html.includes('undefined'));assert(!html.includes('NaN'));
console.log('Method page: actual renderer responds to plant, fuel, period and stop type; global definitions remain visible.');
