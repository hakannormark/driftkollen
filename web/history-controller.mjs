import {compileHistory,analysisTabs,renderHourlyAnalysis,historicalMap,historicalTimeSelection,historicalIntervalLabel,hourlyProduction,focusPeriod} from './history-analytics.mjs';
import {spinner,esc} from './ui.mjs';
export function expectedHistoryMonths(f){
 const from=Math.max(f.from,Date.UTC(2020,0,1)/1000),to=Math.min(f.to,f.now);
 if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from)return 0;
 const a=new Date(from*1000),b=new Date(to*1000-1);
 return (b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth()+1;
}
export class HistoryController{
 constructor({render,getFilters,getData,getEvents,showEvent,setArea,getPage}){Object.assign(this,{renderApp:render,getFilters,getData,getEvents,showEvent,setArea,getPage});this.state={view:'production',peak:'100',peakBasis:'area',threshold:.2,basis:'peak',comparison:'DK',comparisonFuel:'B18',lag:0,priceArea:'SE3',time:null,chartAnchor:null,liveHistory:false,focus:null};this.cache=new Map();this.index=null;this.pending=false;this.failed=false;this.history=compileHistory([]);this.signature='';this.readySignature='';this.checkedAt=0;this.indexCheckedAt=0;}
 requiresHourlyProduction(){const f=this.getFilters(),first=Date.parse(this.getData()?.production?.[0]?.utc)/1000;return !f.unit&&(f.area!=='all'||Number.isFinite(first)&&f.from<first);}
 required(){const page=this.getPage?.()||'production';if(!['production','live','forecasts'].includes(page))return false;return page==='live'?this.state.liveHistory:page==='forecasts'?this.state.auditForecast:this.state.view!=='production'||this.requiresHourlyProduction();}
 markup(f,base){const tabs=analysisTabs(this.state.view);if(!this.required())return tabs+base;if(this.pending&&this.readySignature!==this.signature)return tabs+this.status();let body=this.state.view==='production'?hourlyProduction(this.history,f,f.area):renderHourlyAnalysis(this.history,f,{...this.state,area:f.area});return tabs+this.status()+body+this.focus(f);}
 liveMarkup(f){if(this.pending&&this.readySignature!==this.signature)return this.modeTabs()+this.status();return this.modeTabs()+this.status()+historicalMap(this.history,{...f,time:this.state.time,chartAnchor:this.state.chartAnchor,area:f.area})+this.focus(f);}
 modeTabs(){return `<nav class="analysis-tabs view-tabs live-mode-tabs" aria-label="Tidsperspektiv"><button data-live-mode="now" aria-pressed="${!this.state.liveHistory}" class="${this.state.liveHistory?'':'active'}">Nu</button><button data-live-mode="history" aria-pressed="${this.state.liveHistory}" class="${this.state.liveHistory?'active':''}">Historik</button></nav>`;}
 status(){const expected=expectedHistoryMonths(this.getFilters()),partial=this.history.months.length<expected;return this.pending?`<div class="history-status">${spinner('Hämtar timhistorik')}</div>`:this.failed?'<div class="history-status warning">Timhistorik kunde inte hämtas. <button class="link-button" id="history-retry">Försök igen</button></div>':!this.history.months.length?'<div class="history-status">Timhistorik saknas för perioden. Historiken fylls på automatiskt från 2020 och sidan kontrollerar nya delar var femte minut.</div>':partial?`<div class="history-status"><span class="pill orange">Delvis underlag</span> ${this.history.months.length} av ${expected} månadsdelar för perioden finns. Historiken fylls på automatiskt; sidan kontrollerar nya delar var femte minut.</div>`:'';}
 focus(f){return this.state.focus?focusPeriod(this.history,this.getData(),this.getEvents(),f,{...this.state.focus,area:f.area}):'';}
 async ensure(force=false){
  if(!this.required()||this.pending)return;
  const f=this.getFilters(),sig=Math.floor(f.from/3600)+'|'+Math.floor(f.to/3600);if(!force&&this.signature===sig&&Date.now()-this.checkedAt<300000)return;this.checkedAt=Date.now();this.signature=sig;this.pending=true;this.failed=false;this.renderApp();
  try{
   if(!this.index||force||Date.now()-this.indexCheckedAt>=300000){this.indexCheckedAt=Date.now();const r=await fetch('/api/history',{cache:'no-store'});if(!r.ok)throw Error();this.index=await r.json();if(!Array.isArray(this.index.months))throw Error();}
   const entries=this.index.months.filter(m=>m.from<f.to&&m.to>f.from);
   for(let i=0;i<entries.length;i+=4)await Promise.all(entries.slice(i,i+4).map(async m=>{const old=this.cache.get(m.month);if(old?.fetchedAt===m.fetchedAt)return;const r=await fetch('/api/history?month='+m.month,{cache:'no-cache'});if(!r.ok)throw Error();const d=await r.json();if(d.format!==1||d.month!==m.month)throw Error();if(r.headers.get('X-Drift-Stale')==='1'){d.checks={...d.checks,archive:'previous_version'};}this.cache.set(m.month,{fetchedAt:r.headers.get('X-Drift-Stale')==='1'?'':m.fetchedAt,data:d});}));
   this.history=compileHistory(entries.map(m=>this.cache.get(m.month)?.data).filter(Boolean));this.readySignature=sig;
  }catch{this.failed=true;}finally{this.pending=false;this.renderApp();}
 }
 async eventData(event){
  const from=Math.max(event.start,event.end-7*86400),to=Math.min(Date.now()/1000,event.end+14*86400);
  if(!this.index||Date.now()-this.indexCheckedAt>=300000){const r=await fetch('/api/history',{cache:'no-store'});if(!r.ok)throw Error();this.index=await r.json();this.indexCheckedAt=Date.now();}
  const entries=this.index.months.filter(m=>m.from<to&&m.to>from);
  const data=await Promise.all(entries.map(async m=>{const old=this.cache.get(m.month);if(old?.fetchedAt===m.fetchedAt)return old.data;const r=await fetch('/api/history?month='+m.month,{cache:'no-cache'});if(!r.ok)throw Error();const d=await r.json();if(d.format!==1||d.month!==m.month)throw Error();this.cache.set(m.month,{data:d,fetchedAt:r.headers.get('X-Drift-Stale')==='1'?'':m.fetchedAt});return d;}));
  return data.flatMap(m=>m.units[event.unit]?.rows||[]).filter(([t])=>t>=from&&t+3600<=to).map(([start,mw])=>({start,end:start+3600,mw}));
 }
 bind(root){
  const change=(key,value)=>{this.state[key]=value;this.state.focus=null;this.renderApp();};
  root.querySelectorAll('[data-analysis-view]').forEach(b=>b.onclick=()=>change('view',b.dataset.analysisView));
  root.querySelectorAll('[data-live-mode]').forEach(b=>b.onclick=()=>{this.state.liveHistory=b.dataset.liveMode==='history';this.renderApp();});
  for(const [id,key,numeric]of [['peak-mode','peak'],['peak-basis','peakBasis'],['low-threshold','threshold',true],['low-basis','basis'],['comparison-area','comparison'],['comparison-fuel','comparisonFuel'],['correlation-lag','lag',true],['price-area','priceArea']]){const el=root.querySelector('#'+id);if(el)el.onchange=e=>change(key,numeric?Number(e.target.value):e.target.value);}
  root.querySelectorAll('[data-history-from]').forEach(b=>b.onclick=()=>{this.state.focus={from:+b.dataset.historyFrom,to:+b.dataset.historyTo};this.renderApp();root.querySelector('#analysis-focus')?.scrollIntoView({behavior:'smooth',block:'start'});});
  root.querySelectorAll('[data-history-time]').forEach(b=>{const choose=()=>{const time=+b.dataset.historyTime,doc=root.ownerDocument,view=doc?.defaultView,y=view?.scrollY;if(this.state.liveHistory){this.state.chartAnchor=historicalTimeSelection(this.history,{...this.getFilters(),time:this.state.time,chartAnchor:this.state.chartAnchor}).anchor;this.state.time=time;}else this.state.focus={from:time-3*3600,to:time+4*3600};this.renderApp();if(this.state.liveHistory){doc?.querySelector(`[data-history-time="${time}"]`)?.focus?.({preventScroll:true});if(Number.isFinite(y))view.scrollTo(0,y);}};b.onclick=choose;b.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();choose();}}});
  root.querySelectorAll('[data-analysis-event]').forEach(b=>b.onclick=()=>this.showEvent(b.dataset.analysisEvent));
  if(root.querySelector('#close-analysis-focus'))root.querySelector('#close-analysis-focus').onclick=()=>{this.state.focus=null;this.renderApp();};
  if(root.querySelector('#history-retry'))root.querySelector('#history-retry').onclick=()=>this.ensure(true);
  if(this.state.liveHistory){
   const select=area=>{this.setArea(area);this.renderApp();};root.querySelectorAll('[data-map-area]').forEach(b=>{b.onclick=()=>select(b.dataset.mapArea);b.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();select(b.dataset.mapArea)}}});root.querySelectorAll('[data-map-reset]').forEach(b=>b.onclick=()=>select('all'));const area=root.querySelector('#live-map-area');if(area)area.onchange=e=>select(e.target.value);
   const slider=root.querySelector('#history-time');if(slider){
    const times=slider.dataset.times.split(',').map(Number),label=root.querySelector('#history-time-label');
    slider.oninput=e=>{if(label)label.textContent=historicalIntervalLabel(times[+e.target.value],times[+e.target.value]+3600)+' · släpp för att visa';};
    // Keep the native input in place throughout a drag. Commit the expensive
    // map and charts once on release (also covers keyboard changes).
    slider.onchange=e=>{this.state.time=times[+e.target.value];this.state.chartAnchor=this.state.time;this.renderApp();};
    for(const [id,delta]of [['history-prev',-1],['history-next',1]]){const b=root.querySelector('#'+id);if(b)b.onclick=()=>{this.state.time=times[Math.max(0,Math.min(times.length-1,+slider.value+delta))];this.renderApp();};}
   }
  }
 }
}
