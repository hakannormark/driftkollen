import {revisionSeries} from './analytics.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(n,d=0)=>new Intl.NumberFormat('sv-SE',{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);
const dur=h=>Math.abs(h)>=48?num(h/24,1)+' dygn':num(h,1)+' h';
const signed=h=>(h>0?'+':'')+dur(h);
const date=(s,time=false)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit',...(time?{hour:'2-digit',minute:'2-digit'}:{})}).format(new Date(s*1000));
const width=(hours,max)=>Math.max(0,Math.min(100,hours/max*100));
function track(hours,original,max,{initial=false,shortened=false}={}){
 const total=width(hours,max),base=width(Math.min(hours,original),max),extra=Math.max(0,total-base);
 return `<div class="incident-track" role="img" aria-label="${initial?'Ursprunglig plan':'Rapporterad stopplängd'}: ${dur(hours)}"><span class="incident-bar ${initial?'initial':shortened?'shorter':'base'}" style="width:${initial?total:base}%"></span>${!initial&&extra>0?`<span class="incident-bar extra" style="left:${base}%;width:${extra}%"></span>`:''}</div>`;
}
function stepLabel(row,index,tolerance){
 if(!index)return 'Ursprunglig plan';
 if(!row.consecutive)return 'Versionslucka före beskedet';
 if(row.extension)return `Förlängning ${row.extensionNumber} · ${signed(row.delta)}`;
 if(row.shortening)return `Förkortning · ${signed(row.delta)}`;
 if(Math.abs(row.startDelta)>tolerance||Math.abs(row.endDelta)>tolerance)return 'Flyttad i kalendern';
 return 'Oförändrad längd';
}
export function versionBars(event,{tolerance=1}={}){
 const series=revisionSeries(event,tolerance),max=Math.max(...series.rows.map(r=>r.hours),1)*1.04;
 const boundary=width(series.first.hours,max);
 return `<div class="revision-plans"><div class="revision-help"><strong>Så ändrades planen, besked för besked</strong><p>Varje stapel visar hela stopplängden i den versionen. Den streckade linjen markerar ursprunglig längd. Alla staplar i denna händelse har samma skala.</p></div><div class="revision-rows">${series.rows.map((r,i)=>{
 const leadText=r.lead===null?'Första tillgängliga beskedet':!r.consecutive?'Ändring över luckan räknas inte':`${r.lead>=0?dur(r.lead)+' före':dur(-r.lead)+' efter'} tidigare sluttid`;
 return `<div class="revision-plan"><div class="revision-plan-heading"><strong>v${r.version} · ${date(r.pub,true)}</strong><span class="pill ${r.extension?'orange':r.shortening?'gray':''}">${stepLabel(r,i,tolerance)}</span></div><div class="revision-plan-bar"><div class="incident-track-wrap"><span class="original-limit" style="left:${boundary}%"></span>${track(r.hours,series.first.hours,max,{initial:i===0,shortened:r.shortening})}</div><strong>${dur(r.hours)}</strong></div><div class="revision-plan-meta"><span>${date(r.start,true)} → ${date(r.end,true)}</span><span class="${r.lead!==null&&r.lead<24&&r.endDelta>tolerance&&r.consecutive?'late-notice':''}">${leadText}</span></div></div>`;
 }).join('')}</div><div class="revision-help bottom"><strong>${series.extensionCount} ${series.extensionCount===1?'förlängning':'förlängningar'} av stopplängden · ${series.endPushCount} framflyttningar av sluttiden</strong><p>En förlängning betyder att längden ökade mer än ${num(tolerance,1)} h från föregående version. En flytt av hela stoppet i kalendern räknas separat. ${series.complete?'':'Kedjan är ofullständig; antalen avser bara kända, direkt efterföljande versioner. '}${series.shorteningCount?'Förkortningar finns också i historiken. Förlängningar summeras därför inte som nettobortfall.':''}</p></div></div>`;
}
export function incidentPanel(events,{now=Date.now()/1000,tolerance=1,scope='longer',sort='growth',limit=6}={}){
 let list=events.filter(e=>!e.cancelled).map(e=>({e,s:revisionSeries(e,tolerance)}));
 if(scope==='longer')list=list.filter(({s})=>s.netHours>tolerance);
 if(scope==='ongoing')list=list.filter(({e})=>e.start<=now&&e.end>now);
 list.sort((a,b)=>sort==='extensions'?b.s.extensionCount-a.s.extensionCount||b.s.netHours-a.s.netHours:sort==='latest'?b.e.last.pub-a.e.last.pub:b.s.netHours-a.s.netHours||b.s.extensionCount-a.s.extensionCount);
 const count=list.length,visible=list.slice(0,limit),max=Math.max(...visible.flatMap(({s})=>[s.first.hours,s.last.hours]),1)*1.04;
 const dayScale=max>=48,unit=dayScale?'dygn':'timmar',scale=dayScale?24:1;
 const settings=`<div class="incident-controls"><label>Visa <select id="incident-scope" aria-label="Vilka stopp ska visas"><option value="longer" ${scope==='longer'?'selected':''}>Stopp som blivit längre</option><option value="all" ${scope==='all'?'selected':''}>Alla rapporterade stopp</option><option value="ongoing" ${scope==='ongoing'?'selected':''}>Pågående enligt UMM</option></select></label><label>Sortera <select id="incident-sort" aria-label="Sortera incidentdiagram"><option value="growth" ${sort==='growth'?'selected':''}>Störst ökning i längd</option><option value="extensions" ${sort==='extensions'?'selected':''}>Flest förlängningar</option><option value="latest" ${sort==='latest'?'selected':''}>Senaste besked</option></select></label><span>Jämför alltid med första publiceringen · tolerans ${num(tolerance,1)} h</span></div>`;
 const axis=visible.length?`<div class="incident-axis"><span>Stopplängd · samma skala (${unit})</span><div>${[0,1,2,3,4].map(i=>`<span style="left:${i*25}%">${num(max*i/4/scale,max/scale<10?1:0)}</span>`).join('')}</div></div>`:'';
 const cards=visible.map(({e,s})=>{
 const ongoing=e.start<=now&&e.end>now,future=e.start>now;
 const label=ongoing?'Pågår · prognos':future?'Planerat · prognos':'Senast rapporterat';
 const change=s.netHours>tolerance?`+${dur(s.netHours)} jämfört med ursprunget`:s.netHours< -tolerance?`${dur(-s.netHours)} kortare än ursprunget`:'Samma längd som ursprunget';
 return `<article class="incident-card" data-incident-id="${esc(e.key)}"><div class="incident-heading"><div><h3>${esc(e.name)} <span>· start ${date(e.start)}</span></h3><div class="incident-badges"><span class="pill ${e.type===1?'red':'gray'}">${e.type===1?'Oplanerat':'Planerat'}</span>${ongoing?'<span class="pill orange">Pågår enligt UMM</span>':''}${!e.complete?'<span class="pill orange">Ofullständig historik</span>':''}</div></div><div class="incident-outcome"><strong>${dur(s.first.hours)} <span>→</span> ${dur(s.last.hours)}</strong><span>${change}${s.ratio!==null&&s.ratio>=1.05?' · '+num(s.ratio,1)+'× så lång':''}</span></div></div><div class="incident-comparison"><div class="incident-bar-label">Ursprunglig plan</div>${track(s.first.hours,s.first.hours,max,{initial:true})}<strong>${dur(s.first.hours)}</strong><div class="incident-bar-label">${label}</div>${track(s.last.hours,s.first.hours,max,{shortened:s.netHours< -tolerance})}<strong>${dur(s.last.hours)}</strong></div><div class="incident-foot"><span><strong>${s.extensionCount}</strong> ${s.extensionCount===1?'förlängning':'förlängningar'} av stopplängden${!e.complete?' (kända versioner)':''} · slut ${date(e.end,true)}</span><span>Första besked ${date(e.first.pub)}${Math.abs(e.start-e.first.start)>tolerance*3600?' · ursprunglig start '+date(e.first.start):''}</span></div><details class="incident-expand"><summary>Visa alla ${e.versions.length} tidsplaner för ${esc(e.name)} <span>↓</span></summary>${versionBars(e,{tolerance})}<div class="incident-source"><button class="link-button" data-incident-detail="${esc(e.key)}">Öppna kommentarer och originalmeddelanden ↗</button></div></details></article>`;
 }).join('');
 return `<section class="panel incident-panel" id="incident-comparison"><div class="panel-head"><div><h2>Så växte stoppen</h2><p class="subtitle">Ursprunglig plan → senaste rapporterade stopplängd. Öppna ett stopp för att följa varje nytt besked.</p></div><span class="tag">HÄNDELSE FÖR HÄNDELSE</span></div>${settings}<div class="incident-legend"><span><i class="initial"></i>Ursprunglig längd</span><span><i class="extra"></i>Extra tid jämfört med ursprunget</span><span><i class="shorter"></i>Förkortad längd</span></div>${axis}<div class="incident-cards">${cards||'<div class="empty"><h3>Inga stopp matchar urvalet</h3><p>Välj alla rapporterade stopp, en längre period eller en annan anläggning.</p></div>'}</div><div class="table-footer"><span>Visar ${visible.length} av ${count} händelser i valt urval.</span>${count>limit?'<button class="button outline small" id="incident-more">Visa 6 till ↓</button>':''}</div><div class="note-line">Stopplängd = rapporterat slut − rapporterad start. Planerade ändringar och flyttad start syns i versionsvyn. Senast rapporterat slut är inte en verifierad faktisk återstart. Pågående stopp visar en prognos.</div></section>`;
}
