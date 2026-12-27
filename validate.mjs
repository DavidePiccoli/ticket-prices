// Checks the database and puts it together into data.json, the one file the app downloads.
// If something is wrong nothing is written, and the app keeps the prices it already has.

// currencies whose symbol the app knows how to write
const CURRENCIES=['GBP','SEK','NOK','DKK','CHF','CZK','HUF','PLN','RON','ISK','ALL','MDL','UAH','RUB','RSD','MKD','BAM','BYN'];

// ---------------------------------------------------------------- rules
// Each one returns what's wrong with a value, or nothing.
const text=v=>typeof v!=='string'||!v.trim()?'must be a text in quotes':/[<>"]/.test(v)?'can’t contain < > or straight quotes: inside a text use the curly ones, “like this”':'';
const link=v=>typeof v==='string'&&/^https?:\/\/[^\s<>"]+$/.test(v)?'':'must be an address that starts with https://';
const day=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&new Date(v+'T00:00Z').toJSON()?.startsWith(v)?'':'must be a day that exists, written like this: "2027-07-01"';
const amount=v=>typeof v!=='number'?'must be a number, without quotes':v<0?'can’t be negative':Math.abs(v*100-Math.round(v*100))>1e-6?'has more than two decimals':'';
const price=v=>!Array.isArray(v)?amount(v):v.length!==3?'an increase that has already been decided is written like this: [1.50, "2027-07-01", 2.00]':amount(v[0])||day(v[1])||amount(v[2]);
const whole=v=>Number.isInteger(v)&&v>0?'':'must be a whole number';
const id=v=>typeof v==='string'&&/^[a-z0-9-]+$/.test(v)?'':'can only have lowercase letters, numbers and hyphens';
const oneOf=(...ok)=>v=>ok.includes(v)?'':`can only be ${ok.map(x=>JSON.stringify(x)).join(' or ')}`;
const flag=v=>v===1?'':'can only be 1; if you don’t need it, remove the line';
const span=v=>typeof v==='number'?whole(v):oneOf('week','month','weekend')(v);
const sentence=v=>!Array.isArray(v)||v.length!==3?'must be made like this: ["text", "https://…", "text of the link"]':text(v[0])||link(v[1])||text(v[2]);
const extra=v=>Array.isArray(v)&&v.length===1?text(v[0]):sentence(v);
// what the daily check reads, when it isn't the price on the page the app opens
const words=v=>Array.isArray(v)&&v.length&&!v.some(t=>typeof t!=='string'||t.split(' | ').some(text))?'':'must be a list of texts: ["…", "…"]';
const block=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length>0;
const inside=(rules,v)=>{for(const k in v){const wrong=rules[k]?.(v[k])??'isn’t a field I know';if(wrong)return`: "${k}" ${wrong}`}return''};
const watch=v=>typeof v==='string'?link(v):block(v)?inside({url:link,link:text,text:words,remind:flag},v):'must be an address, or a block like this: {"url": "https://…", "link": "words in the link to follow", "text": ["words to look for"]}';
const CARD=['price','cap','week','month'], perPrice=v=>block(v)&&Object.keys(v).some(k=>CARD.includes(k));
const cardWatch=v=>perPrice(v)?inside(Object.fromEntries(CARD.map(k=>[k,watch])),v):watch(v);

// * = the field has to be there
const CITY={'name*':text,'country*':text,'alias*':v=>v===''?'':text(v),'checked*':day,ride:text,'where*':text,cur:text,app:()=>'',tap:()=>'',free:()=>'','items*':()=>'',air:()=>'',more:extra,tip:sentence,doubt:text};
const APP={'name*':text,'ios*':whole,'android*':text,'web*':link,infoOnly:flag,does:text,thirdParty:flag,showWhere:flag};
const TAP={'price*':price,cap:price,week:price,month:price,per:text,short:text,name:text,'note*':text,'url*':link,watch:cardWatch,ownCard:flag,about:flag};
const FREE={'note*':text,'url*':link,until:day};
const TICKET={'id*':id,'kind*':oneOf('ticket','day','pass'),'name*':text,'price*':price,rides:whole,span,'note*':text,'url*':link,watch,shop:text,unofficial:flag,about:flag,personal:flag};
const AIRPORT={'name*':text,'price*':price,'note*':text,'url*':link,watch,'go*':text,about:flag};

function examine(thing,rules,where,say){
  if(!thing||typeof thing!=='object'||Array.isArray(thing))return say(`${where}: a block in curly brackets goes here`);
  for(const k in thing)if(!(k in rules)&&!(k+'*' in rules))say(`${where}: I don’t know the field "${k}"`);
  for(const r in rules){
    const k=r.replace('*',''), v=thing[k], wrong=v===undefined?'':rules[r](v);
    if(v===undefined&&r!==k)say(`${where}: the field "${k}" is missing`);
    if(wrong)say(`${where}: "${k}"${wrong.startsWith(':')?'':' '}${wrong}`);
  }
}

// ---------------------------------------------------------------- reading
// iPhones turn straight quotes into curly ones as you type: around a date they can only be a slip
export const straighten=s=>s.replace(/[“”„](\d{4}-\d\d-\d\d)[“”]/g,'"$1"');
// Where JSON stops making sense. Not every message says it: then it's the end of the shortest piece of text that already has the wrong sign in it.
function position(text,message){
  const wrong=n=>{try{JSON.parse(text.slice(0,n));return false}catch(e){return e.message.startsWith('Unexpected token')}};
  const said=message.match(/position (\d+)/);if(said)return+said[1];
  if(!wrong(text.length))return text.length;
  let yes=text.length,no=0;while(yes-no>1){const n=yes+no>>1;if(wrong(n))yes=n;else no=n}
  return yes-1;
}
function read(text,say){
  text=straighten(text);
  try{return JSON.parse(text)}catch(e){
    const line=text.slice(0,position(text,e.message)).split('\n').length, r=text.split('\n')[line-1];
    const decimal=r.match(/:\s*\[?\s*(\d+),(\d+)/);
    say(decimal?`for decimals use the dot: ${decimal[1]}.${decimal[2]}`
      :/:\s*“|”\s*,?\s*$/.test(r)?'there are curly quotes “ ”: around texts you need the straight ones " "'
      :/"price"/.test(r)?'after "price" there’s only the number, without symbols: 1.50'
      :'here, or at the end of the line before, a comma or a bracket is missing or shouldn’t be there',line);
  }
}

// ---------------------------------------------------------------- the check
const amounts=p=>Array.isArray(p)?[p[0],p[2]]:[p];
// The numbers in a rule: how long a ticket lasts and the amounts, like “90 minutes” or “€1.80”. They are what a program can look for by itself.
// “In 12 minutes” and “a 10-minute walk” aren't rules of a ticket, and “not 30 days” is what it doesn't last.
export const numbersIn=text=>[...new Map([
  ...[...text.matchAll(/(?<![\d.,]|\b(?:in|not) (?:\d+-)?)(\d+)(?:[ -](minute|hour|day|week|month)s?|h)(?!\p{L}| walk)/gu)].map(([,n,unit='hour'])=>({says:`${n} ${unit}${n==='1'?'':'s'}`,n:+n,unit})),
  ...[...text.matchAll(/(?<![\d.,])(?:[€£](\d+(?:,\d{3})*(?:\.\d\d?)?)(?!\.?\d)|(\d+(?:,\d{3})*(?:\.\d\d?)?) (?:kr|Ft|Kč|lei|den|KM)(?!\p{L}))/gu)].map(([says,a,b])=>({says,n:+(a??b).replaceAll(',','')}))].map(x=>[x.says,x])).values()];
// What else a rule can be about. A program can only look for transfers; the others are for a person ("hand").
const TOPICS={transfers:/\btransfers?\b|\bchang(?:e|es|ing)\b/i,airport:/\bairports?\b/i,
  'who can use it':/\b(?:person|people|personal|adults|transferable|register|your name|ID|you need the \w+ card|under \d+s)\b/i};
// the sentences of a rule about one of these topics
export const sentences=(text,topic)=>(text??'').split(/(?<=[.;!?]) /).filter(s=>TOPICS[topic].test(s)).join(' ').replace(/[.;]$/,'');
// the parts of a rule that somebody has to check, one by one
const pointsOf=(key,text,topics=TOPICS)=>[...numbersIn(text),...Object.keys(topics).filter(t=>topics[t].test(text)).map(t=>({says:t,...t!=='transfers'&&{hand:1}}))].map(p=>({key:`${key}/${p.says}`,...p}));
const HOURS={hour:1,day:24,week:168,month:720};
// every price of a city, with its rule, a name for the messages and a key that stays the same from one version to the next
export const prices=c=>[
  ...CARD.filter(k=>c.tap?.[k]!==undefined).map(k=>({key:'tap.'+k,name:(c.tap.name||'Contactless card')+{price:'',cap:', daily cap',week:', weekly cap',month:', monthly cap'}[k],price:c.tap[k],rule:k==='price'?c.tap.note:undefined,url:c.tap.url,about:k==='price'&&c.tap.about,watch:perPrice(c.tap.watch)?c.tap.watch[k]:c.tap.watch})),
  ...(c.items||[]).map(x=>({...x,key:x.id,rule:x.note})),
  ...(c.air||[]).map(x=>({...x,key:'air.'+x.name,rule:x.note}))].map(({key,name,price,rule,rides,url,unofficial,about,watch})=>
    ({key,name,price,rule,url,unofficial,about,watch,ride:!!rides||key==='tap.price',points:pointsOf(key,`${name}\n${rule??''}`,key.startsWith('air.')?{}:TOPICS)}));
// What counts as one ride is a rule by itself: it's about the card and all the tickets counted in rides.
export const ride=c=>({key:'one.ride',name:'one ride',rule:c.ride,points:pointsOf('one.ride',c.ride??'')});

// where the daily check reads a price, and what it looks for there: its amount, or some words. "remind": that page may stay old, so a person has to look too
export const target=x=>typeof x.watch==='object'?{url:x.url,link:'',...x.watch}:{url:x.watch??x.url,link:''};
// the name of a page in the memory of the daily check: its address, or the link that leads to it
export const keyOf=t=>t.link?`${t.url} → ${t.link}`:t.url;
// What that memory says about something that has gone from its page no longer counts if somebody has corrected it since, or has looked at it and left it as it is.
export const recall=(m,was,looked)=>!m?.since?m:m.was!==was?{labels:m.labels}:looked>m.since?undefined:m;
// of a price. state.rejected: the day somebody rejected its new price, see answer.mjs
export const priceMemory=(state,c,x)=>{const key=`${c.id}/${x.key}`, no=state.rejected?.[key];return recall(state.prices?.[key],JSON.stringify(x.price),no>c.checked?no:c.checked)};

// cities and rates: the texts of the files. previous: what is published now. confirmed(file): has somebody confirmed the big price changes in this file?
export function validate({cities,rates,updated,previous=null,confirmed=()=>false}){
  const errors=[], about=file=>(text,line)=>{errors.push({file,text,...line&&{line}})};
  const money=read(rates,about('rates.json'));
  if(money)examine(money,{'date*':day,'values*':v=>{for(const k in v)if(!(typeof v[k]==='number'&&v[k]>0))return`: ${k} must be a number, without quotes`;return''}},'The rates',about('rates.json'));
  const tomorrow=new Date(+new Date(updated)+864e5).toJSON().slice(0,10);
  const all=Object.entries(cities).map(([file,content])=>{
    const say=about('cities/'+file), c=read(content,say), here=errors.length;
    if(!c)return null;
    const name=c.name||file, code=file.replace(/\.json$/,'');
    if(id(code))say(`the name of the file ${id(code)}`);
    examine(c,CITY,name,say);
    for(const[k,rules]of[['app',APP],['tap',TAP],['free',FREE]])if(c[k]!==undefined)examine(c[k],rules,`${name}, "${k}"`,say);
    for(const[k,rules]of[['items',TICKET],['air',AIRPORT]])if(c[k]!==undefined){
      if(!Array.isArray(c[k]))say(`${name}: "${k}" must be a list in square brackets`);
      else for(const x of c[k])examine(x,rules,`${name}, “${x?.name||x?.id||k}”`,say);
    }
    if(errors.length>here)return null;
    const seen=new Set;for(const x of c.items){if(seen.has(x.id))say(`${name}: the ticket with id "${x.id}" is there twice`);seen.add(x.id)}
    for(const x of c.items){ // the app counts with these two, not with the words
      const rides=x.name.match(/(\d+)[ -](?:ride|trip)/)?.[1], time=numbersIn(x.name).find(n=>n.unit in HOURS);
      if(rides&&x.rides&&+rides!==x.rides)say(`${name}, “${x.name}”: the name says ${rides} rides, but "rides" is ${x.rides}`);
      if(time&&typeof x.span==='number'&&time.n*HOURS[time.unit]!==x.span*24)say(`${name}, “${x.name}”: the name says ${time.says}, but "span" is ${x.span}`);
    }
    if(!c.tap&&!c.items.some(x=>x.rides===1)&&!(c.free&&!c.free.until))say(`${name}: it needs at least a single ticket ("rides": 1), the card ("tap") or free transport ("free"), otherwise the app doesn’t know what to recommend`);
    if(c.cur&&!CURRENCIES.includes(c.cur))say(`${name}: the app doesn’t know how to write the currency "${c.cur}"`);
    else if(c.cur&&money&&!money.values?.[c.cur])say(`${name}: the currency "${c.cur}" has no exchange rate in rates.json`);
    if(c.checked>tomorrow)say(`${name}: "checked" is a day in the future`);
    const old=previous?.cities.find(x=>x.id===code), were=new Map(old?prices(old).map(x=>[x.key,amounts(x.price)]):[]);
    for(const x of prices(c))if(were.has(x.key))for(const n of amounts(x.price)){
      const e=were.get(x.key);
      if(!e.some(v=>n>=v/2&&n<=v*2)&&!confirmed('cities/'+file))say(`${name}, “${x.name}”: the price goes from ${e.at(-1)} to ${n}. If that’s right open the file again, add an empty line at the end and write the word confirmed in the description of the edit`);
    }
    return{id:code,...c};
  });
  if(errors.length)return{errors,data:null};
  all.sort((a,b)=>a.name.localeCompare(b.name,'en'));
  return{errors,data:{format:1,updated,rates:money,cities:all}};
}
