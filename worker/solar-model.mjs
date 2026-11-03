import SOLAR_CAPACITY from '../data/solar-capacity.json' with {type:'json'};

// These are explicit modelling choices, not measured installation distributions.
export const SOLAR_NODES=[
 {area:'SE1',name:'Luleå',lat:65.58,lon:22.15,weight:.5},{area:'SE1',name:'Skellefteå',lat:64.75,lon:20.95,weight:.5},
 {area:'SE2',name:'Sundsvall',lat:62.39,lon:17.31,weight:.5},{area:'SE2',name:'Östersund',lat:63.18,lon:14.64,weight:.5},
 {area:'SE3',name:'Göteborg',lat:57.71,lon:11.97,weight:.25},{area:'SE3',name:'Stockholm',lat:59.33,lon:18.07,weight:.25},
 {area:'SE3',name:'Linköping',lat:58.41,lon:15.62,weight:.25},{area:'SE3',name:'Örebro',lat:59.27,lon:15.21,weight:.25},
 {area:'SE4',name:'Malmö',lat:55.60,lon:13.00,weight:1/3},{area:'SE4',name:'Växjö',lat:56.88,lon:14.81,weight:1/3},{area:'SE4',name:'Kalmar',lat:56.66,lon:16.36,weight:1/3}
];
export const SOLAR_ASSUMPTIONS={
 version:1,tilt:30,azimuth:0,performance:.85,cellNOCT:45,temperatureCoefficient:-.004,
 // An installation size is only a proxy for its own consumption. No parks are added.
 selfUse:{small:.35,medium:.60,large:0},lowSelfUse:{small:.15,medium:.30,large:0},highSelfUse:{small:.60,medium:.85,large:0},
 lowWeatherMultiplier:.5,highWeatherMultiplier:1.25,
 coverageAssumption:'Förbrukningstillägget förutsätter att egenanvänd solel inte redan ingår i A65. Detta har inte verifierats för varje områdesrapportering.',
 limitations:'Nationella storleksandelar används i alla områden. Väderpunkterna vägs lika inom området. Takriktning, skuggning, snö på panelerna, batterier och faktisk samtidig egenförbrukning är okända. Kapacitet efter 2025 ingår inte. Spannet är scenarier, inte ett statistiskt konfidensintervall.'
};
export function solarWeatherUrl(){
 const u=new URL('https://api.open-meteo.com/v1/forecast');for(const [k,v] of Object.entries({latitude:SOLAR_NODES.map(n=>n.lat).join(','),longitude:SOLAR_NODES.map(n=>n.lon).join(','),hourly:'global_tilted_irradiance,temperature_2m',tilt:30,azimuth:0,past_days:2,forecast_days:2,timezone:'GMT',timeformat:'unixtime'}))u.searchParams.set(k,v);return u;
}
function solarPower(capacity,irradiance,temp,multiplier=1){
 const a=SOLAR_ASSUMPTIONS,g=irradiance*multiplier,cell=temp+(a.cellNOCT-20)/800*g;
 return Math.min(capacity,Math.max(0,capacity*g/1000*a.performance*(1+a.temperatureCoefficient*(cell-25))));
}
export function estimateSolar(weather,{now=Date.now()/1000,capacity=SOLAR_CAPACITY}={}){
 if(!Array.isArray(weather)||weather.length!==SOLAR_NODES.length)throw Error('solar_weather_incomplete');
 const maps=weather.map((d,i)=>{
  const n=SOLAR_NODES[i],h=d?.hourly,u=d?.hourly_units;
  if(!h||u?.time!=='unixtime'||u.global_tilted_irradiance!=='W/m²'||u.temperature_2m!=='°C'||Math.abs(d.latitude-n.lat)>.3||Math.abs(d.longitude-n.lon)>.3||d.utc_offset_seconds!==0)throw Error('solar_weather_invalid');
  if(!Array.isArray(h.time)||h.time.length!==h.global_tilted_irradiance?.length||h.time.length!==h.temperature_2m?.length)throw Error('solar_weather_invalid');
  const map=new Map();h.time.forEach((t,j)=>{if(!Number.isFinite(t)||t%3600||j&&t!==h.time[j-1]+3600)throw Error('solar_weather_invalid');const g=h.global_tilted_irradiance[j],temp=h.temperature_2m[j];if(Number.isFinite(g)&&g>=0&&g<=1500&&Number.isFinite(temp)&&temp>=-80&&temp<=65)map.set(t,{g,temp});});return map;
 });
 const sizeTotal=Object.values(capacity.sizeMW).reduce((s,v)=>s+v,0),fraction=Object.fromEntries(['selfUse','lowSelfUse','highSelfUse'].map(k=>[k,Object.entries(capacity.sizeMW).reduce((s,[size,mw])=>s+mw/sizeTotal*SOLAR_ASSUMPTIONS[k][size],0)]));
 const from=Math.floor((now-48*3600)/900)*900,to=Math.ceil(now/3600)*3600+3600,areas=[];
 for(const area of ['SE1','SE2','SE3','SE4']){
  const nodes=SOLAR_NODES.map((n,i)=>({...n,i})).filter(n=>n.area===area),rows=[];
  for(let start=from;start<to;start+=900){
   // Open-Meteo radiation is the PRECEDING hour mean, ending at its timestamp.
   const hourEnd=(Math.floor(start/3600)+1)*3600,samples=nodes.map(n=>maps[n.i].get(hourEnd));
   if(samples.some(v=>!v)){rows.push({start,end:start+900,mw:null,low:null,high:null});continue;}
   const sum=mult=>nodes.reduce((s,n,j)=>s+solarPower(capacity.areaMW[area]*n.weight,samples[j].g,samples[j].temp,mult),0);
   rows.push({start,end:start+900,mw:sum(1)*fraction.selfUse,low:sum(SOLAR_ASSUMPTIONS.lowWeatherMultiplier)*fraction.lowSelfUse,high:sum(SOLAR_ASSUMPTIONS.highWeatherMultiplier)*fraction.highSelfUse});
  }
  areas.push({area,capacityMW:capacity.areaMW[area],rows});
 }
 const rows=areas[0].rows.map((r,i)=>{const rs=areas.map(a=>a.rows[i]),full=rs.every(v=>v.mw!==null);return {start:r.start,end:r.end,...Object.fromEntries(['mw','low','high'].map(k=>[k,full?rs.reduce((s,v)=>s+v[k],0):null]))};});
 if(!rows.some(r=>r.end>now-7200&&r.mw!==null))throw Error('solar_weather_incomplete');
 return {fetchedAt:now,source:'Solmodell · Energimyndigheten / SCB + Open-Meteo (CC BY 4.0)',sizeMW:capacity.sizeMW,effectiveSelfUseFractions:fraction,capacityDate:capacity.referenceDate,capacityRetrievedAt:capacity.retrievedAt,capacitySources:capacity.sources,weatherSource:'https://open-meteo.com/',weatherResolution:3600,assumptions:SOLAR_ASSUMPTIONS,nodes:SOLAR_NODES,areas:[{area:'all',capacityMW:Object.values(capacity.areaMW).reduce((s,v)=>s+v,0),rows},...areas]};
}
