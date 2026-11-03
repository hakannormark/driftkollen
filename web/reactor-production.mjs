import {displayName,measuredPlantRows,plantCapacity} from './analytics.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(n,d=1)=>new Intl.NumberFormat('sv-SE',{maximumFractionDigits:d}).format(n);
const calendar=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'});
const key=s=>displayName(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const colors=['#236956','#58977e','#99be9c','#aa643f','#ca9673','#e0bd99','#395b85','#628eaf','#917eb0','#b7a8ce'];
const nextDay=d=>new Date(Date.parse(d+'T12:00:00Z')+86400000).toISOString().slice(0,10);
const monthNames=['Jan','Feb','Mars','Apr','Maj','Juni','Juli','Aug','Sep','Okt','Nov','Dec'];

// Keep energy on independently complete Swedish calendar days for each reactor.
// Missing/incomplete days never become zero and negative net generation is preserved.
export function buildReactorProduction(data,{year=new Date().getFullYear(),mode='years',now=Date.now()/1000}={}){
 const source=data.unitProduction,units=(source?.units||[]).filter(u=>u.fuel===14).sort((a,b)=>displayName(a.name).localeCompare(displayName(b.name),'sv',{numeric:true}));
 const reactors=units.map((u,i)=>({...u,label:displayName(u.name),color:colors[i%colors.length],reactor:data.reactors.find(r=>key(r.unitName)===key(u.name)),observations:measuredPlantRows(u,{from:-Infinity,to:Infinity,now})}));
 const firstYear=Number((source?.meta.requestedFromUTC||source?.meta.firstDate||String(year)).slice(0,4));
 const lastYear=Number((source?.meta.lastDate||String(year)).slice(0,4));
 const periods=mode==='months'?Array.from({length:12},(_,i)=>({key:`${year}-${String(i+1).padStart(2,'0')}`,label:monthNames[i],from:`${year}-${String(i+1).padStart(2,'0')}-01`,to:i===11?`${year+1}-01-01`:`${year}-${String(i+2).padStart(2,'0')}-01`})):
  Array.from({length:Math.max(0,lastYear-firstYear+1)},(_,i)=>({key:String(firstYear+i),label:String(firstYear+i),from:`${firstYear+i}-01-01`,to:`${firstYear+i+1}-01-01`}));
 const today=calendar.format(new Date(now*1000));
 for(const p of periods){
  p.cells=reactors.map(u=>{
   const rows=u.observations.filter(r=>r.date>=p.from&&r.date<p.to),complete=rows.filter(r=>r.complete),observed=new Set(rows.map(r=>r.date));
   const activeFrom=u.reactor?.commercialDate?.slice(0,10)||p.from,activeTo=u.reactor?.shutdownDate?nextDay(u.reactor.shutdownDate.slice(0,10)):p.to;
   let expected=0;
   // A shutdown ends the expected series; any observations after shutdown still count.
   for(let d=p.from;d<p.to;d=nextDay(d))if(d>=activeFrom&&d<activeTo||observed.has(d))expected++;
   return {id:u.id,name:u.label,color:u.color,capacity:plantCapacity(data,u,complete),mwh:complete.length?complete.reduce((s,r)=>s+r.mwh,0):null,days:complete.length,expected,first:complete[0]?.date,last:complete.at(-1)?.date,incomplete:rows.length-complete.length,retired:u.reactor?.shutdownDate?.slice(0,10)};
  });
  p.hasData=p.cells.some(c=>c.mwh!==null);p.total=p.hasData?p.cells.reduce((s,c)=>s+(c.mwh??0),0):null;
  p.partial=p.hasData&&p.cells.some(c=>c.days<c.expected);p.future=p.from>=today;
  p.positive=p.cells.reduce((s,c)=>s+Math.max(0,c.mwh??0),0)/1e6;p.negative=p.cells.reduce((s,c)=>s+Math.min(0,c.mwh??0),0)/1e6;
 }
 return {year,mode,periods,reactors:reactors.filter(u=>periods.some(p=>p.cells.find(c=>c.id===u.id).expected)),source:source?.meta};
}

export function renderProductionPeriod(model,index){
 const p=model.periods[index];if(!p)return '';
 const period=model.mode==='months'?`${p.label} ${model.year}`:p.label;
 return `<div class="reactor-production-detail-head"><strong>${esc(period)}</strong><span>${p.total===null?'Ingen uppmätt produktion i underlaget':`${num(p.total/1e6,2)} TWh${p.partial?' · ofullständig period':''}`}</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Reaktor</th><th>Nettoproduktion</th><th>Kapacitetsfaktor*</th><th>Kompletta dygn / förväntade</th><th>Första – sista kompletta dygn</th></tr></thead><tbody>${p.cells.filter(c=>c.expected||c.mwh!==null).map(c=>`<tr><td><strong><i class="reactor-color" style="background:${c.color}"></i>${esc(c.name)}</strong></td><td>${c.mwh===null?'—':num(c.mwh/1000,1)+' GWh'}</td><td>${c.capacity.factor===null?'—':num(c.capacity.factor*100,1)+' %'}<span class="sub">${c.capacity.mw?num(c.capacity.mw,0)+' MW fast referens':'Referenseffekt saknas'}</span></td><td>${c.days} / ${c.expected}${c.days<c.expected?' <span class="sub">Dygn saknas eller är ofullständiga</span>':''}</td><td>${c.first?`${c.first} – ${c.last}`:'—'}</td></tr>`).join('')||'<tr><td colspan="5">Inga reaktorer i underlaget för perioden.</td></tr>'}</tbody></table></div>`;
}

export function renderReactorProduction(model){
 const {year,mode,periods,reactors,source}=model,hasData=periods.some(p=>p.hasData),selected=periods.findLastIndex(p=>p.hasData);
 let graph='';
 if(hasData){
  const w=1100,h=352,left=65,right=25,top=28,bottom=63,positive=Math.max(1,...periods.map(p=>p.positive)),negative=Math.min(0,...periods.map(p=>p.negative)),span=(positive-negative)*1.13,min=negative-(negative<0?span*.035:0),max=min+span,y=v=>top+(max-v)/(max-min)*(h-top-bottom),slot=(w-left-right)/periods.length,bw=Math.min(56,slot*.67);
  let grid='';for(let i=0;i<=4;i++){const v=max*i/4;grid+=`<line class="gridline" x1="${left}" y1="${y(v)}" x2="${w-right}" y2="${y(v)}"/><text x="${left-12}" y="${y(v)+4}" text-anchor="end">${num(v,v<10?1:0)}</text>`;}
  const bars=periods.map((p,i)=>{
   const x=left+(i+.5)*slot;let up=0,down=0;
   const rects=p.cells.map(c=>{if(c.mwh===null||c.mwh===0)return '';const value=c.mwh/1e6,base=value>0?up:down;if(value>0)up+=value;else down+=value;return `<rect x="${x-bw/2}" y="${y(Math.max(base,base+value))}" width="${bw}" height="${Math.abs(y(base+value)-y(base))}" fill="${c.color}"><title>${esc(c.name)} · ${p.label}: ${num(c.mwh/1000,1)} GWh · ${c.days}/${c.expected} kompletta dygn</title></rect>`;}).join('');
   return `<g class="production-stack" role="button" tabindex="0" data-production-period="${i}" aria-pressed="${i===selected}" aria-label="Visa produktion per reaktor ${p.label}${mode==='months'?' '+year:''}${p.partial?', ofullständig period':''}"><title>${p.label}: ${p.total===null?'Data saknas':num(p.total/1e6,2)+' TWh'+(p.partial?' · Ofullständig period':'')}</title><rect class="stack-hit" x="${x-slot/2+2}" y="${top}" width="${slot-4}" height="${h-top-bottom+36}" fill="transparent"/>${rects}${!p.hasData?`<text x="${x}" y="${y(0)-9}" text-anchor="middle">—</text>`:''}<text class="stack-period" x="${x}" y="${h-33}" text-anchor="middle">${p.label}${p.partial?'*':''}</text>${!p.hasData?`<text class="stack-missing" x="${x}" y="${h-17}" text-anchor="middle">${p.future?'Framtid':'Data saknas'}</text>`:''}</g>`;
  }).join('');
  graph=`<div class="reactor-production-scroll"><svg class="reactor-production-svg" viewBox="0 0 ${w} ${h}" role="group" aria-label="Staplad uppmätt nettoproduktion per reaktor i TWh. Välj en stapel för värden och datatäckning."><text x="${left}" y="14">TWh</text>${grid}<line class="stack-zero" x1="${left}" y1="${y(0)}" x2="${w-right}" y2="${y(0)}"/>${bars}</svg></div>`;
 }else graph='<div class="empty"><h3>Inga produktionsdata för valt år</h3><p>Det hämtade ENTSO-E-underlaget börjar 2015. Framtida produktion kan inte visas.</p></div>';
 return `<section class="panel reactor-production-panel" id="reactor-production"><div class="panel-head"><div><h2>Reaktorernas elproduktion${mode==='months'?' · '+year:''}</h2><p class="subtitle">Uppmätt nettoproduktion. Varje färg är en reaktor; hela stapeln är summan. Klicka för exakta värden och datatäckning.</p></div><label class="year-select-label">Visa<select id="reactor-production-mode" aria-label="Tidsindelning för reaktorernas produktion"><option value="years" ${mode==='years'?'selected':''}>År över historiken</option><option value="months" ${mode==='months'?'selected':''}>Månader i valt år</option></select></label></div><div class="production-stack-legend">${reactors.map(u=>`<span><i class="reactor-color" style="background:${u.color}"></i>${esc(u.label)}</span>`).join('')}</div>${graph}<div class="note-line">* Ofullständig period: saknade eller ofullständiga dygn ingår inte i summan. Ett streck betyder att mätdata saknas, inte noll produktion. Negativ nettoproduktion (egenförbrukning) visas under nollinjen.</div>${hasData?`<div id="reactor-production-selection" aria-live="polite">${renderProductionPeriod(model,selected)}</div>`:''}<div class="note-line">* Kapacitetsfaktor = nettoenergi ÷ (referenseffekt × täckta timmar under reaktorns driftliv). PRIS aktuell/sista nettoeffekt används som fast referens; historiska effektändringar är inte justerade. Ofullständiga perioder gäller endast täckta dygn. Källa: <a href="https://transparency.entsoe.eu/" target="_blank" rel="noopener">ENTSO-E · produktion per produktionsenhet (A73)</a>. Endast kompletta svenska kalenderdygn, med samtliga generatorer i den hämtade serien. Förväntade dygn räknas fram till permanent avställning; rapporterade dygn efter avställning tas också med.${source?` Hämtat ${source.generatedAt.slice(0,10)}. Underlaget sträcker sig till ${source.lastDate}; sista dygnet kan vara ofullständigt.`:''}</div></section>`;
}
