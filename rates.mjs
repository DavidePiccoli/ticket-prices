// `node rates.mjs` updates rates.json, the exchange rates behind the "about €…" amounts, when one of them has moved by at least 1%.
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

// free and without a registration: https://github.com/fawazahmed0/exchange-api
const SOURCES=['https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/eur.json','https://latest.currency-api.pages.dev/v1/currencies/eur.json'];

export function updated(old,{date,eur}){
  if(!/^\d{4}-\d\d-\d\d$/.test(date))throw new Error(`the rates have a strange date: ${date}`);
  if(date<=old.date)return null;
  let moved=false;
  const values=Object.fromEntries(Object.entries(old.values).map(([k,before])=>{
    const now=eur[k.toLowerCase()], change=Math.abs(now/before-1);
    if(typeof now!=='number'||!(change<.3))throw new Error(`the ${k} rate goes from ${before} to ${now}: I don’t believe it, the old ones stay`);
    if(change>=.01)moved=true;
    return[k,now<10?+now.toFixed(4):+now.toPrecision(4)];
  }));
  return moved?{date,values}:null;
}

async function download(){
  for(const u of SOURCES)try{const r=await fetch(u,{signal:AbortSignal.timeout(20000)});if(r.ok)return await r.json()}catch{}
  throw new Error('the rates can’t be downloaded');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)try{
  const file=new URL('rates.json',import.meta.url), r=updated(JSON.parse(await readFile(file,'utf8')),await download());
  if(r)await writeFile(file,JSON.stringify(r,null,2)+'\n');
  console.log(r?`rates updated to ${r.date}`:'no rate has moved by at least 1%');
}catch(e){console.log(`::warning title=Rates::${e.message}`)} // not worth stopping for: they are approximate amounts, and tomorrow it tries again
