import {estimateSolar,solarWeatherUrl} from '../worker/solar-model.mjs';
// A browser fallback avoids depending on a shared hosting egress quota. All
// coordinates are fixed sample cities; no device location, cookies or token.
let browserWeather=null,browserWeatherAt=0,browserFailureAt=0;
export async function loadLiveSolar(fetcher=globalThis.fetch,{now=Date.now()/1000}={}){
 let server=null;
 try{const r=await fetcher('/api/live/solar',{cache:'no-store'});if(r.ok)server=await r.json();if(server?.areas?.length&&!server.refreshError)return server;}catch{}
 if(browserWeather&&now-browserWeatherAt<1800)return {...estimateSolar(browserWeather,{now}),fetchedAt:browserWeatherAt,weatherAccess:'browser'};
 if(now-browserFailureAt<600){if(server)return server;throw Error('solar_weather_unavailable');}
 try{
  const r=await fetcher(solarWeatherUrl(),{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(!r.ok)throw Error('solar_weather_unavailable');
  const text=await r.text();if(text.length>2000000)throw Error('solar_weather_invalid');const weather=JSON.parse(text),model=estimateSolar(weather,{now});
  browserWeather=weather;browserWeatherAt=now;browserFailureAt=0;return {...model,weatherAccess:'browser'};
 }catch{
  browserFailureAt=now;
  if(browserWeather)return {...estimateSolar(browserWeather,{now}),fetchedAt:browserWeatherAt,weatherAccess:'browser',refreshError:'source_unavailable'};
  if(server)return server;throw Error('solar_weather_unavailable');
 }
}
