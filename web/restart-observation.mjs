import {analysisPanel,esc,num,stamp,spinner} from './ui.mjs';
import {compare,plantCapacity} from './analytics.mjs';
export function observedRestart(rows,event,mw,{threshold=.1,hold=3}={}){
 if(!(mw>0)||event.last.mw<mw*.9)return {status:'not_full_stop'};
 let below=0,armed=false,above=0,start=null,previous=null,restart=null,full=0,fullAt=null;
 for(const row of [...rows].sort((a,b)=>a.start-b.start)){
  if(!Number.isFinite(row.mw)||previous!==null&&row.start!==previous){below=0;above=0;armed=false;full=0;}
  previous=row.end;
  if(!Number.isFinite(row.mw))continue;
  if(row.mw<mw*threshold){below++;above=0;if(below>=2)armed=true;}
  else{below=0;if(armed&&restart===null){if(!above)start=row.start;above++;if(above>=hold)restart=start;}}
  if(restart!==null&&row.mw>=mw*.9){if(!full)fullAt=row.start;full++;if(full>=hold)return {status:'observed',restart,full:fullAt};}else{full=0;fullAt=null;}
 }
 return restart!==null?{status:'observed',restart,full:null}:{status:'insufficient'};
}
export function restartAudit(history,data,events,f,{pending=false}={}){
 if(pending&&!history.months.length)return analysisPanel('Mätbaserad återstartsindikator',spinner('Hämtar timdata'));
 const results=[];let eligible=0;
 for(const e of events){if(!compare(e,f).eligible)continue;const unit=data.unitProduction?.units.find(u=>u.id===e.unit);if(!unit)continue;const mw=plantCapacity(data,unit,[]).mw;if(!(mw>0)||e.last.mw<mw*.9)continue;eligible++;
  const rows=(history.units[e.unit]?.rows||[]).filter(r=>r.start>=Math.max(e.start,e.end-7*86400)&&r.end<=Math.min(f.now,e.end+14*86400)),r=observedRestart(rows,e,mw);if(r.status==='observed')results.push({e,...r,delta:(r.restart-compare(e,f).baseline.end)/3600});
 }
 const mean=results.length?results.reduce((s,r)=>s+r.delta,0)/results.length:null,held=results.filter(r=>Math.abs(r.delta)<=f.tolerance).length;
 return analysisPanel('Mätbaserad återstartsindikator',`<div class="analysis-stats"><div><strong>${results.length} / ${eligible}</strong><span>kedjor med tolkningsbart mätutfall</span></div><div><strong>${num(mean===null?null:mean/24,1)} dygn</strong><span>genomsnittlig avvikelse från vald plan</span></div><div><strong>${results.length?num(held/results.length*100,1)+' %':'—'}</strong><span>inom ±${num(f.tolerance,1)} h</span></div></div><div class="table-wrap"><table><thead><tr><th>Anläggning</th><th>Uppmätt uppgång*</th><th>Mot vald plan</th><th>Historik</th></tr></thead><tbody>${results.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)).slice(0,12).map(r=>`<tr><td>${esc(r.e.name)}</td><td>${stamp(r.restart)}</td><td>${num(r.delta/24,1)} dygn</td><td><button class="link-button" data-analysis-event="${esc(r.e.key)}">Granska ↗</button></td></tr>`).join('')||'<tr><td colspan="4">Timunderlaget räcker ännu inte för mätbaserade utfall i detta urval.</td></tr>'}</tbody></table></div>`,'',`* Minst 10 % av fast referenseffekt i tre timmar efter minst två timmar under gränsen. Endast jämförbara avslutade kedjor med minst 90 % rapporterad begränsning ingår. Sökning: sju dagar före och fjorton dagar efter senaste UMM-slut. Luckor bryter följden. Underlaget är ett delurval, inte ett mått på alla stopp. Flera UMM-kedjor kan avse samma fysiska händelse. Tiden avser en timgräns, inte exakt återstartminut.`);
}
export function renderRestartObservation(rows,event,mw,{threshold=.1,hold=3}={}){
 const r=observedRestart(rows,event,mw,{threshold,hold});
 const controls=`<div class="analysis-controls"><label>Produktion över<select id="restart-threshold">${[.05,.1,.2].map(v=>`<option value="${v}" ${v===threshold?'selected':''}>${v*100} %</option>`).join('')}</select></label><label>Minst<select id="restart-hold">${[2,3,6].map(v=>`<option value="${v}" ${v===hold?'selected':''}>${v} timmar</option>`).join('')}</select></label></div>`;
 const body=r.status==='not_full_stop'?'<p class="empty">Den rapporterade begränsningen är mindre än 90 % av referenseffekten. Ingen återstartsindikator beräknas.</p>':r.status!=='observed'?'<p class="empty">Timdata räcker ännu inte för att fastställa en återstart med vald definition.</p>':`<div class="analysis-stats"><div><strong>${stamp(r.restart)}</strong><span>produktion över ${threshold*100} % i minst ${hold} timmar</span></div><div><strong>${r.full!==null?stamp(r.full):'—'}</strong><span>minst 90 % i ${hold} timmar</span></div><div><strong>${num((r.restart-event.first.end)/3600,1)} h</strong><span>mot första rapporterade sluttiden</span></div></div>`;
 return analysisPanel('Vad visar den uppmätta produktionen?',body,controls,`ENTSO-E A73. Före återstart krävs minst två sammanhängande timmar under tröskeln. Luckor bryter följden. Datumet är början av första kvalificerande timintervallet, inte en exakt startminut. Fast referenseffekt ${num(mw)} MW. Sökfönstret är sju dagar före senaste rapporterade slut och fjorton dagar efter; en tidigare återstart kan ligga utanför fönstret.`);
}
