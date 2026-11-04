export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const num=(v,d=0)=>Number.isFinite(v)?new Intl.NumberFormat('sv-SE',{maximumFractionDigits:d}).format(v):'—';
export const stamp=t=>Number.isFinite(t)?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short',timeStyle:'short'}).format(new Date(t*1000)):'—';
export const spinner=(label='Hämtar')=>`<span class="loading-state" role="status"><span class="wait-spinner" aria-hidden="true">${Array.from({length:12},(_,i)=>`<i style="--spoke:${i}"></i>`).join('')}</span><span>${esc(label)}</span></span>`;
export const disclosure=(text,label='Om beräkningen')=>`<details class="method-note"><summary>${label}</summary><div>${text}</div></details>`;
export const analysisPanel=(title,body,controls='',note='')=>`<section class="panel analysis-panel"><div class="panel-head"><h2>${title}</h2>${controls}</div>${body}${note?disclosure(note):''}</section>`;

// Keep definitions one click away. Dates, legends and warnings remain visible.
export function tidyCopy(root){
 if(!root)return;
 for(const el of root.querySelectorAll('.note-line,.chart-caption,.revision-help p,.insight,.solar-explanation')){
  if(el.closest('.method-note')||el.closest('#method-documentation')||el.querySelector('button,input,select,[tabindex]')||el.textContent.trim().length<125)continue;
  const details=document.createElement('details');details.className='method-note';const summary=document.createElement('summary');summary.textContent=el.classList.contains('insight')?'Tolkning':'Om underlaget';details.append(summary);el.before(details);details.append(el);
 }
 for(const section of root.querySelectorAll('.method-grid>.panel.prose,.panel:has(>.prose)')){const title=section.querySelector('h2');if(!title)continue;const details=document.createElement('details');details.className='panel method-block';const summary=document.createElement('summary');summary.textContent=title.textContent;const body=document.createElement('div');while(section.firstChild)body.append(section.firstChild);details.append(summary,body);section.replaceWith(details);}
 for(const el of root.querySelectorAll('.live-empty,.price-empty'))if(/Hämtar/.test(el.textContent)&&!el.querySelector('.wait-spinner'))el.innerHTML=spinner(el.textContent);
 for(const p of root.querySelectorAll('.panel-head .subtitle')){
  if(p.textContent.length>110){p.remove();}
 }
}
