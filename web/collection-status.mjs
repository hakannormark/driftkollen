const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=s=>s&&Number.isFinite(Date.parse(s))?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(s)):'—';
const sourceName={umm:'Nord Pool · driftmeddelanden',esett:'eSett · produktion per kraftslag',entsoe:'ENTSO-E · produktion per anläggning',live:'Livelägets källor',solar:'Solmodell',pris:'Reaktorregister',capacity:'Installerad effekt'};
const sourceLabel={umm:'Driftmeddelanden',esett:'Produktion per kraftslag',entsoe:'Produktion per anläggning',live:'Liveläget'};
const maxCheckAge={umm:10800,live:7200,esett:129600,entsoe:129600};
function sourceIssue(s,now){
 const name=sourceLabel[s.source]||sourceName[s.source]||s.source;
 if(s.status==='deferred')return {kind:'deferred',text:`${name}: hämtningen väntar på skrivbudget. Sparade data visas.`};
 if(s.status==='failed')return {kind:'failed',text:`${name}: senaste hämtningen misslyckades. Tidigare sparade data behålls.`};
 if(s.status==='partial')return {kind:'partial',text:`${name}: senaste hämtningen var ofullständig. Vissa uppgifter kan vara äldre.`};
 const checked=Date.parse(s.checked_at||s.successful_at)/1000;
 if(Number.isFinite(checked)&&now-checked>(maxCheckAge[s.source]||32*86400))return {kind:'delayed',text:`${name}: väntar på ny hämtning. Senast kontrollerat ${when(s.checked_at||s.successful_at)}.`};
 return null;
}
export function renderCollectionStatus(d,{details=false,now=Date.now()/1000}={}){
 if(!d?.configured)return '';
 if(d.status==='unavailable')return '<div class="collection-status warning" role="status">Insamlingsstatus kunde inte hämtas. Kontrollera datumen vid respektive källa; äldre sparade data kan visas.</div>';
 const sources=d.sources||[],issues=sources.map(s=>sourceIssue(s,now)).filter(Boolean),bad=issues.length>0,onlyDelayed=bad&&issues.every(s=>s.kind==='delayed'),latest=d.runs?.[0],storage=d.archive?.bytes||0,quota=d.kvWrites,quotaWarning=quota?.used>=quota?.limit*.8;
 if(!details&&!bad&&!quotaWarning)return '';
 const onlyDeferred=bad&&issues.every(s=>s.kind==='deferred');
 const title=onlyDeferred?'Hämtning väntar på skrivbudget':onlyDelayed?'Automatisk hämtning är försenad':bad?'Uppdatering med källproblem':'Automatiska uppdateringar';
 const messages=issues.map(s=>s.text);
 if(onlyDelayed)messages.push('Senaste hämtningarna lyckades. Nästa schemalagda körning inväntas.');
 if(quotaWarning)messages.push('Driftkollens skrivbudget börjar ta slut');
 if(!messages.length)messages.push('Senaste hämtningarna lyckades');
 let html=`<div class="collection-status ${bad||quotaWarning?'warning':''}" role="status"><div><strong>${title}</strong><span>Datautgåva: ${when(d.active?.createdAt)}${latest?' · senaste körning '+when(latest.finished_at||latest.started_at):''}</span></div><div class="collection-issues">${messages.map(s=>`<span>${esc(s)}</span>`).join('')}${bad||quotaWarning?'<a href="#method">Visa källstatus</a>':''}</div></div>`;
 if(!details)return html;
 html+=`<section class="panel"><div class="panel-head"><div><h2>Automatisk insamling · källstatus</h2></div></div><div class="table-wrap"><table class="live-table"><thead><tr><th>Källa</th><th>Senast kontrollerad</th><th>Senast lyckad</th><th>Täckning till</th><th>Status</th></tr></thead><tbody>${sources.map(s=>`<tr><td>${esc(sourceName[s.source]||s.source)}</td><td>${when(s.checked_at)}</td><td>${when(s.successful_at)}</td><td>${esc(s.coverage_end?.slice(0,10)||'—')}</td><td>${({ok:'Hämtat',seed:'Startdata · ej kontrollerat på nytt',partial:'Ofullständigt · äldre data kan visas',failed:'Hämtning misslyckades · tidigare utgåva bevarad',deferred:'Väntar på skrivbudget'}[s.status])||'Okänd'}</td></tr>`).join('')}</tbody></table></div><div class="note-line">${quota?`KV-skrivningar för Driftkollen: ${esc(quota.used)} av ${esc(quota.limit)} reserverade per UTC-dygn. Återställs ${when(quota.resetAt)}. Detta är sajtens räknare, inte hela Cloudflare-kontots användning. ${quota.protectedWrites?`${esc(quota.reserved)} skrivningar skyddas för löpande uppdateringar; ${esc(quota.historyAvailable)} återstår för historik och kontroller. `:''}Vid gränsen pausas nya skrivningar och tidigare sparade värden behålls. `:''}Lagring: ${(storage/1000000).toLocaleString('sv-SE',{maximumFractionDigits:1})} MB av den interna gränsen 800 MB${storage>600000000?' · närmar sig gränsen':''}. Reaktorregister och installerad soleffekt är separata daterade underlag.</div></section>`;
 if(d.history){
  const h=d.history,names={'umm-audit':'Driftmeddelanden · full kontroll','production-history':'Äldre anläggningsproduktion','verify-backup':'Återställningskontroll','history-refresh':'Äldre timhistorik','history-recent':'Senaste timhistoriken'},labels={pending:'Väntar',running:'Pågår',deferred:'Uppskjuten · återupptas automatiskt',failed:'Misslyckad · nytt försök planerat',succeeded:'Klar'};
  html+=`<section class="panel"><div class="panel-head"><div><h2>Historik och bakgrundsjobb</h2><p class="subtitle">${esc(h.months)} av ${esc(h.target)} månadsdelar hämtade · ${esc(h.missing)} återstår${h.autoBackfill?' · automatisk påfyllning aktiv':''}. En hämtad månad kan ha luckor i enskilda källserier.</p></div></div>${d.maintenance?.length?`<div class="table-wrap"><table class="live-table"><thead><tr><th>Kontroll</th><th>Period</th><th>Status</th><th>Senast ändrad</th></tr></thead><tbody>${d.maintenance.map(t=>`<tr><td>${esc(names[t.kind]||t.kind)}</td><td>${esc(t.month||t.cycle)}</td><td>${esc(labels[t.status]||t.status)}${t.retry_after?` · tidigast ${when(t.retry_after)}`:''}</td><td>${when(t.updated_at)}</td></tr>`).join('')}</tbody></table></div>`:''}<div class="note-line">${d.scheduler?.status==='dispatched'?`Cloudflare startade senast ett insamlingsjobb ${when(d.scheduler.checkedAt)}. Detta bekräftar starten, inte att hämtningen är klar.`:d.scheduler?.status==='failed'?'Cloudflares schematrigger misslyckades. GitHubs reservschema finns kvar.':'Schematriggerns senaste status visas efter första körningen.'} Historikpåfyllning och kontroller återupptas automatiskt när budget finns.</div></section>`;
 }
 return html;
}
