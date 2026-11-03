const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(v,d=2)=>new Intl.NumberFormat('sv-SE',{maximumFractionDigits:d}).format(v);
const calendar=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'});
const clock=s=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',hour:'2-digit',minute:'2-digit'}).format(s*1000);
const fullClock=s=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}).format(s*1000);
const nextDate=d=>new Date(Date.parse(d+'T12:00Z')+86400000).toISOString().slice(0,10);
export function priceMidnight(date){
 const utc=Date.parse(date+'T00:00Z'),offset=new Intl.DateTimeFormat('en',{timeZone:'Europe/Stockholm',timeZoneName:'longOffset'}).formatToParts(utc).find(p=>p.type==='timeZoneName').value;
 return utc/1000-Number(offset.match(/GMT([+-]\d+)/)?.[1]||0)*3600;
}
export function priceDayModel(prices,area,now=Date.now()/1000){
 const source=prices?.areas?.find(a=>a.area===area),today=calendar.format(now*1000),tomorrow=nextDate(today);
 return [today,tomorrow].map((date,i)=>{
  const from=priceMidnight(date),to=priceMidnight(nextDate(date));
  const points=(source?.points||[]).filter(p=>Number.isFinite(p.value)&&Number.isFinite(p.start)&&Number.isFinite(p.end)&&p.end>p.start&&p.start<to&&p.end>from).map(p=>({...p,start:Math.max(from,p.start),end:Math.min(to,p.end)})).sort((a,b)=>a.start-b.start);
  const hours=points.reduce((n,p)=>n+(p.end-p.start)/3600,0),values=points.map(p=>p.value);
  return {date,label:i?'I morgon':'I dag',from,to,points,hours,expected:(to-from)/3600,complete:Math.abs(hours-(to-from)/3600)<.00001,min:values.length?Math.min(...values):null,max:values.length?Math.max(...values):null,mean:hours?points.reduce((n,p)=>n+p.value*(p.end-p.start)/3600,0)/hours:null};
 });
}
function dayChart(day,{min,max,now}){
 const w=580,h=230,p={l:58,r:18,t:25,b:38},x=t=>p.l+(t-day.from)/(day.to-day.from)*(w-p.l-p.r),y=v=>p.t+(max-v)/(max-min)*(h-p.t-p.b);
 let grid='';for(let i=0;i<4;i++){const v=min+(max-min)*i/3;grid+=`<line class="gridline" x1="${p.l}" x2="${w-p.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${p.l-8}" y="${y(v)+4}" text-anchor="end">${num(v,0)}</text>`;}
 for(let t=day.from;t<day.to;t+=6*3600)grid+=`<text x="${x(t)}" y="${h-11}" text-anchor="middle">${clock(t)}</text>`;
 grid+=`<text x="${w-p.r}" y="${h-11}" text-anchor="end">24:00</text>`;
 let path='';for(let i=0;i<day.points.length;i++){const point=day.points[i],prev=day.points[i-1],join=prev&&Math.abs(prev.end-point.start)<.001;path+=(join?'L':'M')+x(point.start)+','+y(point.value)+'L'+x(point.end)+','+y(point.value);}
 const color=day.label==='I dag'?'#236956':'#426d98';
 const hits=day.points.map(p=>`<rect x="${x(p.start)}" y="25" width="${Math.max(1,x(p.end)-x(p.start))}" height="${h-63}" fill="transparent"><title>${day.date} · ${fullClock(p.start)}–${fullClock(p.end)}: ${num(p.value)} EUR/MWh</title></rect>`).join('');
 const marker=now>=day.from&&now<day.to?`<line x1="${x(now)}" x2="${x(now)}" y1="${p.t}" y2="${h-p.b}" stroke="#a26845" stroke-dasharray="4 4"/><text x="${Math.min(w-p.r-20,x(now)+5)}" y="17" fill="#a26845">Nu</text>`:'';
 return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${day.label} ${day.date}: publicerade områdespriser i EUR per MWh"><text x="${p.l}" y="14">EUR/MWh</text>${grid}${min<0?`<line x1="${p.l}" x2="${w-p.r}" y1="${y(0)}" y2="${y(0)}" stroke="#849b91"/>`:''}<path d="${path}" fill="none" stroke="${color}" stroke-width="2.5"/>${marker}${hits}</svg>`;
}
export function renderAreaPrices(prices,area,{now=Date.now()/1000}={}){
 if(area==='all')return '';
 const days=priceDayModel(prices,area,now),values=days.flatMap(d=>d.points.map(p=>p.value)),low=Math.min(0,...values),high=Math.max(1,...values),pad=(high-low)*.08,min=low<0?low-pad:0,max=high+pad;
 return `<section class="panel area-price-panel" id="area-price-chart"><div class="panel-head"><div><h2>Elpris · ${esc(area==='DELU'?'DE/LU':area)} · i dag och i morgon</h2><p class="subtitle">Publicerade dagen före-priser i EUR/MWh, utan skatter och avgifter. Svenska dygn och tider (CET/CEST). Samma prisskala i båda diagrammen.</p></div></div><div class="area-price-days">${days.map(day=>`<article><div class="price-day-heading"><h3>${day.label} <span>${day.date}</span></h3><span>${day.points.length?(day.complete?'Hela dygnet':'Del av dygnet'):'Inga priser i underlaget ännu'}</span></div>${day.points.length?dayChart(day,{min,max,now}):`<div class="price-day-empty">${day.label==='I morgon'?'Morgondagens priser visas när de finns publicerade och har hämtats.':'Dagens priser saknas i det hämtade underlaget.'}</div>`}${day.points.length?`<p class="price-day-summary">Lägst <strong>${num(day.min)}</strong> · högst <strong>${num(day.max)}</strong> · medel <strong>${num(day.mean)}</strong> EUR/MWh${day.complete?'':' · medel endast över täckta intervall'}</p><details class="price-day-values"><summary>Visa pris per intervall · ${num(day.hours,2)} av ${num(day.expected,0)} timmar</summary><div class="table-wrap"><table><thead><tr><th>Intervall (svensk tid)</th><th>EUR/MWh</th></tr></thead><tbody>${day.points.map(p=>`<tr><td>${fullClock(p.start)}–${fullClock(p.end)}</td><td>${num(p.value)}</td></tr>`).join('')}</tbody></table></div></details>`:''}</article>`).join('')}</div><div class="note-line">ENTSO-E A44${prices?.fetchedAt?' · hämtat '+calendar.format(prices.fetchedAt*1000)+' '+clock(prices.fetchedAt):''}. ${prices?.refreshError?'Senaste hämtningen misslyckades; tidigare verifierat underlag visas. ':''}Luckor fylls inte med noll eller tidigare pris. Morgondagens priser visas bara för publicerade intervall.</div></section>`;
}
