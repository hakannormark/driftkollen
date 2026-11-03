import {displayName} from './analytics.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(n,d=0)=>new Intl.NumberFormat('sv-SE',{maximumFractionDigits:d}).format(n);
const date=(s,time=false)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit',...(time?{hour:'2-digit',minute:'2-digit'}:{})}).format(new Date(s*1000));
const key=s=>displayName(s).toLowerCase().replace(/[^a-z0-9]/g,'');
export function swedishMidnight(day){const t=Date.parse(day+'T00:00:00Z'),offset=new Intl.DateTimeFormat('en',{timeZone:'Europe/Stockholm',timeZoneName:'longOffset'}).formatToParts(new Date(t)).find(p=>p.type==='timeZoneName').value;return t/1000-Number(offset.match(/GMT([+-]\d+)/)?.[1]||0)*3600}
const nextDay=d=>new Date(Date.parse(d+'T12:00:00Z')+86400000).toISOString().slice(0,10);
// Mark only observed, consecutive revisions that lengthened the duration AND
// moved its end later. A pure calendar shift is not an extension. Intersecting
// these windows with the latest positive-MW profile removes retracted tails.
export function extensionWindows(event,tolerance=1){
 const windows=[];
 for(let i=1;i<event.versions.length;i++){
  const prev=event.versions[i-1],v=event.versions[i];
  if(v.v!==prev.v+1)continue;
  if(((v.end-v.start)-(prev.end-prev.start))/3600>tolerance&&(v.end-prev.end)/3600>tolerance&&v.start<prev.end)windows.push([prev.end,v.end]);
 }
 const merged=[];
 for(const w of windows.sort((a,b)=>a[0]-b[0])){const last=merged.at(-1);if(last&&w[0]<=last[1])last[1]=Math.max(last[1],w[1]);else merged.push([...w])}
 return merged;
}
function capacityHistory(events){
 const history=[];
 for(const e of events)for(const v of e.versions)for(const u of v.units){
  // Trust explicit station capacities. Migrated generator-only capacities are
  // not station capacities; exact parent references elsewhere provide those.
  if(u.capacity>0&&(u.sub===u.id||u.capacity>u.generatorCapacity+.01))history.push({pub:v.pub,capacity:+u.capacity});
 }
 return history.sort((a,b)=>a.pub-b.pub);
}
function effectiveLoss(active){
 const subs=new Map();let whole=0,explicitFull=false,capacity=0;
 for(const r of active){capacity=Math.max(capacity,r.capacity);if(r.whole){whole=Math.max(whole,r.mw);if(r.available===0||r.mw>=r.capacity-.01)explicitFull=true}else subs.set(r.sub,Math.max(subs.get(r.sub)||0,r.mw))}
 const mw=Math.min(capacity,Math.max(whole,[...subs.values()].reduce((a,b)=>a+b,0)));
 return {mw,capacity,level:explicitFull||mw>=capacity-.01?'full':'partial'};
}
function same(a,b){return a.state===b.state&&a.type===b.type&&a.level===b.level&&a.extended===b.extended&&a.forecast===b.forecast&&a.mw===b.mw&&a.capacity===b.capacity&&a.keys.join('|')===b.keys.join('|')}
export function buildReactorYear(events,reactors,{year,asOf,coverageStart,tolerance=1}={}){
 const start=swedishMidnight(year+'-01-01'),end=swedishMidnight((year+1)+'-01-01');
 if(!(Number.isInteger(year)&&Number.isFinite(start)&&Number.isFinite(asOf)&&Number.isFinite(coverageStart)))throw new Error('Invalid reactor year boundaries');
 const nuclear=events.filter(e=>e.fuel==='nuclear'),names=new Map();for(const e of nuclear)names.set(key(e.name),e.unit);
 const fleet=reactors.filter(r=>Date.parse(r.commercialDate)/1000<end&&(!r.shutdownDate||swedishMidnight(nextDay(r.shutdownDate.slice(0,10)))>start));
 const rows=fleet.map(reactor=>{
  const name=displayName(reactor.unitName),unit=names.get(key(name)),all=nuclear.filter(e=>e.unit===unit&&unit),history=capacityHistory(all);
  const lifeStart=swedishMidnight(reactor.commercialDate.slice(0,10)),lifeEnd=reactor.shutdownDate?swedishMidnight(nextDay(reactor.shutdownDate.slice(0,10))):Infinity;
  const records=[];
  for(const e of all.filter(e=>!e.cancelled)){
   const windows=extensionWindows(e,tolerance);
   const ref=[...history].reverse().find(r=>r.pub<=e.last.pub)?.capacity||history[0]?.capacity||reactor.netElectricalCapacity;
   for(const u of e.last.units)for(const p of u.periods){
    const mw=Number(p[2]);if(!(mw>0&&p[1]>p[0]&&p[0]<end&&p[1]>start))continue;
    const cap=u.sub===u.id||u.capacity>u.generatorCapacity+.01?+u.capacity:ref;
    if(!(cap>0))continue;
    const a=Math.max(start,p[0],lifeStart),b=Math.min(end,p[1],lifeEnd);if(b<=a)continue;
    records.push({start:a,end:b,mw,available:p[3],capacity:cap,sub:u.sub,whole:u.id===u.sub,type:e.last.type,key:e.key,event:e,windows});
   }
  }
  const edges=new Set([start,end]);
  for(const t of [asOf,coverageStart,lifeStart,lifeEnd])if(t>start&&t<end)edges.add(t);
  for(const r of records){edges.add(r.start);edges.add(r.end);for(const [a,b]of r.windows){if(a>r.start&&a<r.end)edges.add(a);if(b>r.start&&b<r.end)edges.add(b)}}
  const ordered=[...edges].sort((a,b)=>a-b),pieces=[];
  for(let i=0;i<ordered.length-1;i++){
   const a=ordered[i],b=ordered[i+1],mid=(a+b)/2,active=records.filter(r=>r.start<=mid&&r.end>mid),forecast=a>=asOf;
   let part={start:a,end:b,state:'none',type:null,level:null,extended:false,forecast,mw:0,capacity:null,keys:[],events:[]};
   if(mid<lifeStart||mid>=lifeEnd)part.state='inactive';
   else if(active.length){
    const types=new Set(active.map(r=>r.type));const loss=effectiveLoss(active);
    part={...part,state:'restricted',...loss,type:types.size>1?'mixed':types.has(1)?'unplanned':'planned',extended:active.some(r=>r.windows.some(([s,e])=>mid>=s&&mid<e)),keys:[...new Set(active.map(r=>r.key))].sort(),events:[...new Map(active.map(r=>[r.key,r.event])).values()]};
   }else if(mid<coverageStart)part.state='unknown';else if(forecast)part.state='forecast';
   const last=pieces.at(-1);if(last&&same(last,part))last.end=b;else pieces.push(part);
  }
  let fullHours=0,partialHours=0,extendedHours=0;
  for(const p of pieces){const hours=Math.max(0,Math.min(p.end,asOf)-p.start)/3600;if(p.state==='restricted'){if(p.level==='full')fullHours+=hours;else partialHours+=hours;if(p.extended)extendedHours+=hours}}
  return {name,unit:unit||reactor.unitName,reactor,pieces,fullHours,partialHours,extendedHours};
 }).sort((a,b)=>a.name.localeCompare(b.name,'sv',{numeric:true}));
 return {year,start,end,asOf,coverageStart,rows,months:Array.from({length:13},(_,m)=>swedishMidnight((m===12?year+1:year)+'-'+String(m%12+1).padStart(2,'0')+'-01'))};
}
export function stateLabel(piece){if(piece.state==='none')return 'Ingen rapporterad begränsning';if(piece.state==='unknown')return 'Utanför historikens täckning';if(piece.state==='forecast')return 'Efter senaste datahämtning – utfall saknas';if(piece.state==='inactive')return 'Ej kommersiellt i drift enligt PRIS';return `${piece.level==='full'?'Fullstopp':'Delvis nedsatt effekt'} · ${piece.type==='mixed'?'planerat och oplanerat överlappar':piece.type==='unplanned'?'oplanerat':'planerat'}${piece.extended?' · förlängd del':''}${piece.forecast?' · prognos':''}`}
const COLORS={none:'#b7d1ae',unknown:'#e4e7e0',forecast:'#e7eae5',inactive:'#d5d9d2',planned:'#6b91a5',unplanned:'#bd7264',mixed:'#927493'};
export function renderReactorYear(model,{minYear=2013,maxYear=new Date().getFullYear()+1}={}){
 const {year,start,end,asOf,rows}=model,x0=164,x1=1160,w=x1-x0,h=103+rows.length*68,x=t=>x0+(t-start)/(end-start)*w;
 const months=['JAN','FEB','MAR','APR','MAJ','JUN','JUL','AUG','SEP','OKT','NOV','DEC'];
 let svg=`<svg class="reactor-year-svg" viewBox="0 0 1190 ${h}" role="group" aria-label="Reaktorernas år ${year}, gemensam tidsaxel januari till december"><defs><pattern id="year-partial" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M-1 1l2-2M0 6l6-6M5 7l2-2" stroke="white" stroke-opacity=".72" stroke-width="1.5"/></pattern><pattern id="year-unknown" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M0 7L7 0" stroke="#b7bfb0" stroke-width="1"/></pattern></defs>`;
 for(let i=0;i<12;i++){const a=x(model.months[i]),b=x(model.months[i+1]);svg+=`<text class="year-month" x="${(a+b)/2}" y="26" text-anchor="middle">${months[i]}</text><line class="year-month-line" x1="${a}" y1="39" x2="${a}" y2="${h-37}"/>`}
 svg+=`<line class="year-month-line" x1="${x1}" y1="39" x2="${x1}" y2="${h-37}"/>`;
 rows.forEach((row,ri)=>{const y=56+ri*68;svg+=`<text class="year-reactor-name" x="15" y="${y+14}">${esc(row.name)}</text><text class="year-reactor-stat" x="15" y="${y+32}">${fmt(row.fullHours/24,1)} dygn fullstopp*</text>`;
 row.pieces.forEach((p,pi)=>{const left=x(p.start),actual=(p.end-p.start)/(end-start)*w,width=Math.max(p.state==='restricted'?1.15:0,actual),color=p.state==='restricted'?COLORS[p.type]:COLORS[p.state];const title=`${row.name}: ${date(p.start,true)} – ${date(p.end,true)}. ${stateLabel(p)}${p.state==='restricted'?`. ${fmt(p.mw)} av ${fmt(p.capacity)} MW otillgängliga`:''}`;
 svg+=`<g class="annual-piece ${p.state==='restricted'?'interactive':''}" data-year-row="${ri}" data-year-piece="${pi}" role="button" tabindex="0" aria-label="${esc(title)}"><title>${esc(title)}</title><rect x="${left}" y="${y}" width="${width}" height="28" fill="${color}" ${p.state==='restricted'&&p.forecast?'fill-opacity=".65" stroke="'+color+'" stroke-dasharray="3 2"':''}/>${p.state==='restricted'&&p.level==='partial'?`<rect x="${left}" y="${y}" width="${width}" height="28" fill="url(#year-partial)"/>`:''}${p.state==='unknown'||p.state==='forecast'?`<rect x="${left}" y="${y}" width="${actual}" height="28" fill="url(#year-unknown)"/>`:''}${p.extended?`<rect class="year-extension-ribbon" x="${left}" y="${y+22}" width="${width}" height="6" fill="#e5a242"/>`:''}</g>`;
 });});
 if(asOf>start&&asOf<end){const cx=x(asOf);svg+=`<line class="year-data-cutoff" x1="${cx}" y1="38" x2="${cx}" y2="${h-36}"/><text class="year-cutoff-label" x="${Math.min(cx+6,x1-120)}" y="${h-17}">Data t.o.m. ${date(asOf)}</text>`}
 svg+='</svg>';
 const options=Array.from({length:maxYear-minYear+1},(_,i)=>maxYear-i).map(y=>`<option value="${y}" ${y===year?'selected':''}>${y}${y>new Date().getFullYear()?' · planer':''}</option>`).join('');
 return `<section class="panel reactor-year-panel" id="reactor-year"><div class="panel-head"><div><h2>Reaktorernas år · ${year}</h2><p class="subtitle">En rad per reaktor. Samma tidsaxel för hela året. Klicka på en markering för tider och källor.</p></div><label class="year-select-label">År <select id="reactor-year-select" aria-label="År i reaktoröversikten">${options}</select></label></div><div class="year-legend"><span><i style="background:${COLORS.none}"></i>Ingen rapporterad begränsning</span><span><i style="background:${COLORS.planned}"></i>Planerat</span><span><i style="background:${COLORS.unplanned}"></i>Oplanerat</span><span><i style="background:${COLORS.mixed}"></i>Överlapp av båda typerna</span><span><i class="year-ribbon-swatch"></i>Förlängd del</span><span><i class="year-partial-swatch"></i>Delvis nedsatt effekt</span><span><i class="year-future-swatch"></i>Utfall saknas</span></div><div class="year-reading-key"><strong>Hel färgyta = rapporterat fullstopp. Vit skraffering = delvis nedsatt effekt. Orange underkant = förlängd del.</strong><span>Grönt betyder att ingen begränsning har hittats i UMM, inte att full produktion är uppmätt.</span></div><div class="reactor-year-scroll">${svg}</div><div id="annual-selection" class="annual-selection" aria-live="polite"><p>Välj en period i diagrammet för att granska den.</p></div><div class="note-line">* Fullstoppsdygn summerar rapporterade tidsintervall fram till senaste datahämtning, exklusive prognoser. Data hämtad ${date(asOf,true)}. Färgade markeringar till höger om datagränsen är prognoser; omarkerad framtid har inget verifierat utfall. Diagrammet visar alla kärnreaktorer och stopptyper för valt år, oavsett övriga filter. Delar av stopp kortare än en pixel visas som tunna markörer.</div></section>`;
}
export function renderYearSelection(model,rowIndex,pieceIndex){
 const row=model.rows[rowIndex],p=row?.pieces[pieceIndex];if(!p)return '';
 return `<div class="year-selection-heading"><div><strong>${esc(row.name)}</strong><p>${date(p.start,true)} — ${date(p.end,true)}</p></div><span class="pill ${p.extended?'orange':p.type==='unplanned'?'red':'gray'}">${esc(stateLabel(p))}</span></div>${p.state==='restricted'?`<div class="year-selection-facts"><span><b>${fmt(p.mw)} MW</b>rapporterat otillgängliga</span><span><b>${fmt(p.capacity)} MW</b>rapporterad referenseffekt</span><span><b>${fmt((p.end-p.start)/3600,1)} h</b>markerat tidsintervall</span></div><div class="year-event-links">${p.events.map(e=>`<button class="button outline small year-event-detail" data-event-key="${esc(e.key)}">${esc(e.name)} · ${e.last.type===1?'oplanerat':'planerat'} · ${e.versions.length} versioner ↗</button>`).join('')}</div><p>${p.forecast?'Detta är en rapporterad prognos efter senaste datahämtningen. ':''}${p.extended?'Den orange delen överlappar tid som lagts till när en känd version både ökade stopplängden och flyttade sluttiden framåt. ':''}Öppna meddelandet för orsak, alla versioner och eventuella luckor.</p>`:`<p>${p.state==='none'?'Det finns inget positivt kapacitetsbortfall rapporterat i de hämtade meddelandena under denna period. Det räcker inte för att verifiera att reaktorn var i full drift.':p.state==='forecast'?'Tiden ligger efter senaste hämtningen. Här visas ingen bekräftad driftstatus.':p.state==='unknown'?'Perioden ligger före den hämtade historikens början. Driftstatus antas inte vara normal.':'Reaktorn var ännu inte kommersiellt i drift eller var permanent avställd enligt PRIS. Avställningsdagen behandlas med datumupplösning.'}</p>`}`;
}
