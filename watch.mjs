// `node watch.mjs` visits the official pages and says which prices are no longer there: they may have changed. A person decides, it never edits a price.
// .github/workflows/watch.yml starts it once a day.
import {execFile,execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {anchor,howMuch} from './publish.mjs';
import {prices,target} from './validate.mjs';

// ---------------------------------------------------------------- reading a page
// robots.txt, where a website says what programs may not visit: the longest rule that fits wins
export function forbidden(robots,url){
  const{pathname,search}=new URL(url);
  let forAll=false, names=false, rule=['allow',''];
  for(const line of robots.split('\n')){
    const[,field,v]=line.replace(/#.*/,'').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/)||[], k=field?.toLowerCase();
    if(k==='user-agent'){forAll=v==='*'||names&&forAll;names=true;continue}
    if(k)names=false;
    if(!forAll||!v||k!=='allow'&&k!=='disallow')continue;
    const shape=new RegExp('^'+v.replace(/[.+?^{}()|[\]\\]/g,'\\$&').replaceAll('*','.*').replace(/\$(?!$)/g,'\\$'));
    if(shape.test(pathname+search)&&(v.length>rule[1].length||v.length===rule[1].length&&k==='allow'))rule=[k,v];
  }
  return rule[0]==='disallow';
}
const SIGNS={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',euro:'€',pound:'£'};
// signs written as codes: &euro; and &#8364; in a page, \u20ac in open data
const decoded=s=>s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));|\\u([\da-f]{4})/gi,(all,x,n,name,u)=>name?SIGNS[name]??all:String.fromCodePoint(n?+n:parseInt(x||u,16)));
export const textOf=html=>decoded(html.replace(/<!--[\s\S]*?-->|<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();

// Where is this price written in this text? With two decimals the number is enough; a whole one, like 10, also needs its currency next to it.
const CURRENCY={EUR:'€|eur(?:[aeo]s?)?',GBP:'£|gbp',SEK:'kr(?:onor)?|sek',NOK:'kr(?:oner)?|nok',DKK:'kr(?:oner)?|dkk',CHF:'chf|s?fr',CZK:'kč|czk|kc',HUF:'ft|huf|forints?',PLN:'zł|pln|zl',RON:'lei|ron',ISK:'kr(?:ónur)?|isk',ALL:'lekë?|all',MDL:'lei|mdl',UAH:'₴|грн|uah|hryvnias?',RUB:'₽|руб|rub|rubles?|р',RSD:'din|rsd|дин',MKD:'ден|den|mkd|denars?',BAM:'km|bam',BYN:'br|byn|руб|rubles?|р'};
function places(text,n,cur='EUR'){
  const v=`(?:${CURRENCY[cur]})`, rest=Math.round(n%1*100), whole=String(Math.trunc(n)).replace(/(?=(?:\d{3})+$)(?!^)/g,'[\\s.,’\']?');
  // not the end of a longer number: neither 13.50 for 3.50 nor 2 750 for 750
  const number=`(?<!\\d[.,’']?)${/^\d{3}$/.test(Math.trunc(n))?'(?<!\\d\\s)':''}(?<n>${whole})`, end='(?![.,]?\\d)';
  const decimals=rest?`[.,]${rest%10?String(rest).padStart(2,'0'):rest/10+'0?'}`:'(?:[.,]00|[.,:][-–])';
  const forms=[number+decimals+end,...rest?[]:[`(?<!\\p{L})${v}\\.?\\s?${number}${end}`,`${number}(?:[.,]0)?\\s?${v}(?!\\p{L})`]];
  return forms.flatMap(f=>[...text.matchAll(new RegExp(f,'giud'))].map(m=>m.indices.groups.n[0]));
}
export const has=(text,n,cur)=>places(text,n,cur).length>0;

// The words before a price, to notice when they are followed by another one: with 1.50 written in two places the number alone wouldn't tell.
// Every number in them becomes #, so that they stay the same when the prices around change.
function labelled(text){
  let flat='', last=0;const at=new Map, from=new Map;
  for(const m of text.matchAll(/\d+/g)){flat+=text.slice(last,m.index);at.set(flat.length,m.index);from.set(m.index,flat.length);flat+='#';last=m.index+m[0].length}
  flat+=text.slice(last);
  return{flat,from,followedBy:label=>{const l=[];for(let i=flat.indexOf(label+'#');i>=0;i=flat.indexOf(label+'#',i+1))l.push(at.get(i+label.length));return l}};
}
// for each place, the shortest words that on this page are always followed by this price
function labelsOf(text,where){
  const{flat,from,followedBy}=labelled(text), found=new Set;
  for(const p of where){
    const i=from.get(p), before=flat.slice(Math.max(0,i-200),i);
    for(const m of[...before.matchAll(/(?<=\s|^)\S/g)].reverse()){
      const label=before.slice(m.index);
      if(label.length<8||!/\p{L}.*\p{L}.*\p{L}/u.test(label)||!followedBy(label).every(x=>where.has(x)))continue;
      found.add(label);break;
    }
    if(found.size===12)break;
  }
  return[...found];
}

// ---------------------------------------------------------------- visiting the pages
const run=promisify(execFile), wait=ms=>new Promise(ok=>setTimeout(ok,ms));
// it says openly that it's a program, the way search engines do
let name;const agent=()=>name??=run('google-chrome',['--version']).then(r=>r.stdout.match(/\d+/)[0],()=>143).then(v=>`Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; price-check/1.0) Chrome/${v}.0.0.0 Safari/537.36`);
const get=async url=>fetch(url,{headers:{'user-agent':await agent(),'accept-language':'en',accept:'text/html,application/pdf;q=0.9,*/*;q=0.8'},signal:AbortSignal.timeout(90000)});
async function pdf(bytes){
  const p=run('pdftotext',['-layout','-','-'],{maxBuffer:6e7});
  p.child.stdin.on('error',()=>{}).end(bytes);
  return(await p).stdout.replace(/\s+/g,' ');
}
// the page as Chrome shows it, once it has finished drawing itself
export async function browser(url){
  const dir=await mkdtemp(join(tmpdir(),'chrome-')), root=process.getuid?.()===0?['--no-sandbox']:[]; // Chrome refuses its own sandbox only to the root user
  try{return(await run('google-chrome',[...root,'--headless=new','--disable-gpu','--no-first-run','--mute-audio','--window-size=1280,2000','--lang=en','--user-data-dir='+dir,'--user-agent='+await agent(),'--virtual-time-budget=15000','--timeout=20000','--dump-dom',url],{maxBuffer:6e7,timeout:40000,env:{PATH:process.env.PATH,HOME:dir}})).stdout}
  finally{await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})}
}
const owner=u=>new URL(u).hostname.split('.').slice(-2).join('.'), steps=u=>new URL(u).pathname.split('/').filter(Boolean).length;
const plain=s=>s.replace(/\s+/g,' ').trim().toLowerCase();
// the addresses behind the links with these words in their text or in their address: at most three, because this year's and next year's price lists are often side by side
function linksWith(html,base,words){
  const found=new Set;
  for(const[,a,b,c,inside]of html.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi)){
    const u=URL.parse(decoded(a??b??c).trim(),base);
    if(u&&/^https?:$/.test(u.protocol)&&plain(textOf(inside)+' '+u).includes(plain(words)))found.add(u.href.replace(/#.*/,''));
  }
  return[...found].slice(0,3);
}
const CHALLENGE=/captcha|verify(?:ing)? (?:that )?(?:you|your browser)|(?:are|believe) you(?: are)?(?: not)? a (?:ro)?bot|incident id/i;

// Gives what it has read of each page, and of what is behind each link to follow ("page → words of the link"):
//   {text,whole} the text; when it isn't whole, what is missing from it may still be on the page
//   {gone} the page no longer exists
//   {why} it can't be read: "forbidden" by robots.txt, "refused" because we are a program, "unreachable"
// pages: for each address, the words of the links to follow ('' is the page itself) with what recognises a text with everything we look for.
// Eight websites at a time and one page at a time from each. After a refusal, or any trouble, a website is left alone until tomorrow, when it starts from another page.
export async function visit(pages,{chrome=browser,pause=2000,day=0}={}){
  const readings=new Map, sites=[...Map.groupBy(pages.keys(),u=>new URL(u).origin)], robots=new Map;
  const rules=origin=>{if(!robots.has(origin))robots.set(origin,get(origin+'/robots.txt').then(r=>r.status>=500?null:r.ok?r.text():'').catch(()=>null));return robots.get(origin)};
  const drawn=async u=>{await wait(pause);return chrome(u).catch(()=>'')};
  // enough(html,text): is everything we look for already there?
  async function open(u,enough){
    const r=await rules(new URL(u).origin);
    if(r===null)return{why:'unreachable'};
    if(forbidden(r,u))return{why:'forbidden'};
    await wait(pause);
    const p=await get(u);
    if([404,410].includes(p.status))return{gone:true};
    if([202,401,403,429].includes(p.status)||p.ok&&owner(p.url)!==owner(u))return{why:'refused'};
    if(!p.ok)return{why:'unreachable'};
    const bytes=Buffer.from(await p.arrayBuffer());
    if(bytes.toString('latin1',0,5)==='%PDF-')return{text:await pdf(bytes),whole:true,html:''};
    const html=bytes.toString(), text=textOf(html);
    if(enough(html,text))return{text,whole:true,html};
    if(text.length<1500&&CHALLENGE.test(text))return{why:'refused'};
    if(steps(u)>1&&steps(p.url)<2)return{gone:true}; // sent back to the home page
    const later=await drawn(u), laterText=textOf(later), all=text+' '+laterText;
    return{text:all,whole:enough(html+later,all)||laterText.length>=1000,html:html+later}; // anything shorter is an error or a “prove you’re not a robot”
  }
  const tried=(...a)=>open(...a).catch(()=>({why:'unreachable'}));
  async function site([,l]){
    const first=day%l.length;let stop;
    for(const u of[...l.slice(first),...l.slice(0,first)]){
      const wanted=pages.get(u), links=[...wanted.keys()].filter(Boolean), self=wanted.get('')??(()=>true);
      const r=stop??await tried(u,(html,text)=>self(text)&&links.every(w=>linksWith(html,u,w).length));
      if(r.why&&r.why!=='forbidden')stop=r;
      const{html,...reading}=r;readings.set(u,reading);
      for(const w of links){
        const key=`${u} → ${w}`;
        if(html===undefined){readings.set(key,reading);continue}
        const found=linksWith(html,u,w), behind=[];
        for(const x of found)behind.push(await tried(x,(_,text)=>wanted.get(w)(text)));
        const read=behind.filter(x=>x.text!==undefined);
        readings.set(key,!found.length?{text:'',whole:reading.whole}:!read.length?{why:behind[0].why??'unreachable'}:{text:read.map(x=>x.text).join(' '),whole:read.length===found.length&&read.every(x=>x.whole)});
      }
    }
  }
  await Promise.all(Array.from({length:8},async()=>{for(let s;s=sites.pop();)await site(s)}));
  return readings;
}

// ---------------------------------------------------------------- what has gone
const daysBetween=(a,b)=>(Date.parse(b)-Date.parse(a))/864e5;
// for a month before and after a planned increase both prices are fine: pages are updated earlier or later
const valid=(p,today)=>{if(!Array.isArray(p))return[p];const days=daysBetween(p[1],today);return days<-30?[p[0]]:days>30?[p[2]]:[p[0],p[2]]};
const keyOf=t=>t.link?`${t.url} → ${t.link}`:t.url;
const followable=x=>x.watch||!x.about&&x.price!==0; // an approximate or free one only if somebody has said what to look for
const phrase=(text,s)=>{const t=plain(text).replaceAll('"',''), w=plain(s);for(let i=t.indexOf(w);i>=0;i=t.indexOf(w,i+1))if(!/[\p{L}\d-]$/u.test(t.slice(0,i))&&!(/\d$/.test(w)&&/^[.,]?\d/.test(t.slice(i+w.length))))return true;return false};
const findIn=(text,x,c,today)=>{const words=target(x).text;return words?{there:words.every(w=>w.split(' | ').some(one=>phrase(text,one)))}:(where=>({where,there:where.size>0}))(new Set(valid(x.price,today).flatMap(n=>places(text,n,c.cur))))};

export function toRead({cities},today){
  const pages=new Map, add=(u,w,test)=>{const p=pages.get(u)??pages.set(u,new Map).get(u);if(w||test||!p.size)p.set(w,[...p.get(w)??[],...test?[test]:[]])};
  for(const c of cities)for(const x of prices(c)){
    const t=target(x);
    if(t.url!==x.url||!t.link)add(x.url,''); // the app opens this one: it has to exist
    if(followable(x))add(t.url,t.link,text=>findIn(text,x,c,today).there);
  }
  return new Map([...pages].map(([u,p])=>[u,new Map([...p].map(([w,tests])=>[w,text=>tests.every(f=>f(text))]))]));
}

// In the memory of the check a price it follows has "labels", the words before it on its page. "since" is the day it went missing and "sure" means that it was missing on another day too;
// "unread" is the day its page stopped opening. A price it can't follow has only "why".
export function compare({cities},state,readings,today){
  const next={prices:{},pages:{}}, changed=[], gone=[], byHand=[];
  let known=0, lost=0;
  const step=(before,missing)=>missing===null?before:!missing?{}:!before?.since?{since:today}:before.since<today?{...before,sure:1}:before;
  for(const c of cities){
    const alone=[];
    for(const x of prices(c)){
      const t=target(x), read=readings.get(keyOf(t)), key=`${c.id}/${x.key}`, place={id:c.id,city:c.name};
      for(const u of new Set([x.url,t.url]))if(!next.pages[u]){
        const r=readings.get(u), p=step(state.pages[u],!r||r.why?null:!!r.gone);
        if(p?.since)next.pages[u]=p;
        if(p?.sure)gone.push({url:u,since:p.since,...place});
      }
      const why=!followable(x)?'about':read?.gone?'gone':read?.why??(!read?'unreachable':read.whole?'absent':'refused');
      let before=state.prices[key];if(!before?.labels||!followable(x))before=undefined;
      const was=JSON.stringify(x.price);
      if(before?.since)if(before.was!==was)before={labels:before.labels}; // somebody has corrected it: now the page has to say the new one
        else if(c.checked>before.since)before=undefined; // somebody has looked at it since and left it as it is: they're right
      const text=followable(x)&&read?.text, found=text?findIn(text,x,c,today):{there:false};
      // the words that came before it are followed by something else
      const followedBy=before?.labels.length&&text&&found.where?labelled(text).followedBy:()=>[], moved=!!before?.labels.some(l=>{const after=followedBy(l);return after.length&&after.every(p=>!found.where.has(p))});
      const there=found.there&&!moved, missing=there?false:moved||read?.whole?true:null;
      if(!there&&!before){next.prices[key]={why};alone.push(x.name);continue} // never seen on that page: nothing to compare with
      if(before&&!before.since&&missing!==null){known++;if(missing)lost++}
      const labels=there?found.where?labelsOf(text,found.where):[]:before.labels, unread=missing===null?before.unread??today:undefined;
      if(unread&&!before.sure&&daysBetween(unread,today)>14){next.prices[key]={why};alone.push(x.name);continue}
      const{since,sure}=step(before,missing);
      next.prices[key]={labels,...since&&{since,was},...sure&&{sure},...unread&&{unread}};
      if(sure)changed.push({...place,name:x.name,amount:howMuch(x,c.cur),url:t.url,since});
      if(t.remind)alone.push(x.name);
    }
    if(alone.length&&daysBetween(c.checked,today)>90)byHand.push({id:c.id,city:c.name,names:alone});
  }
  if(lost>5&&lost*2>known)throw new Error(`${lost} prices out of ${known} went missing in a single day: it must be a fault in this check, not the prices`);
  return{state:next,changed,gone,byHand};
}

// ---------------------------------------------------------------- the notice: a single page on GitHub, always up to date. GitHub writes to its owner only when something is added.
export function notice({changed,gone,byHand},repo){
  const line=(x,what,see)=>`- **${x.city}**, ${what} · ${see} · [edit](https://github.com/${repo}/edit/main/cities/${x.id}.json)`;
  return[
    changed.length&&`These prices are no longer on their official page. They may have changed.\n\n${changed.map(x=>line(x,`${x.name}: ${x.amount} in the app`,`[open](${x.url})`)).join('\n')}`,
    gone.length&&`These pages no longer exist. If the app has a link to one of them, it leads nowhere.\n\n${gone.map(x=>line(x,x.url,`[open](${x.url})`)).join('\n')}`,
    byHand.length&&`Nobody has checked these cities for three months, and the program can’t be sure of these prices by itself.\n\n${byHand.map(x=>line(x,x.names.join(', '),`[prices](https://github.com/${repo}/blob/main/PRICES.md#${anchor(x.city)})`)).join('\n')}`,
    'If a price has changed, correct it. If it’s still right, just put today’s date in `"checked"`. This page is updated every morning: the lines you have dealt with disappear by themselves.'].filter(Boolean).join('\n\n');
}
const TITLE='Prices to check';
export function report(found,repo,gh=(...a)=>execFileSync('gh',a,{encoding:'utf8'})){
  const open=JSON.parse(gh('issue','list','--app','github-actions','--json','number,title,body')).find(x=>x.title===TITLE), n=String(open?.number);
  const body=notice(found,repo), lines=s=>s.split(/\r?\n/).filter(r=>r.startsWith('- '));
  if(!lines(body).length)return open&&gh('issue','close',n,'--comment','All good.');
  if(!open)return gh('issue','create','--title',TITLE,'--body',body,'--assignee',repo.split('/')[0]);
  const before=lines(open.body), added=lines(body).filter(r=>!before.includes(r));
  if(added.length||before.length!==lines(body).length)gh('issue','edit',n,'--body',body);
  if(added.length)gh('issue','comment',n,'--body','New today:\n\n'+added.join('\n'));
}

const count=(n,what)=>`${n} ${what}${n===1?'':'s'}`;
async function watch({NOW,PAUSE,GITHUB_REPOSITORY}){
  const read=async f=>JSON.parse(await readFile(f,'utf8')), today=(NOW||new Date().toISOString()).slice(0,10);
  const data=await read('data.json'), state=existsSync('state.json')?await read('state.json'):{prices:{},pages:{}}, pages=toRead(data,today);
  const readings=await visit(pages,{pause:+(PAUSE??2000),day:Date.parse(today)/864e5}), closed=[...pages.keys()].filter(u=>{const r=readings.get(u);return!r.gone&&!r.whole});
  if(closed.length*4>pages.size*3)throw new Error(`only ${count(pages.size-closed.length,'page')} out of ${pages.size} could be read: it must be a fault`);
  const r=compare(data,state,readings,today), all=Object.values(r.state.prices);
  await writeFile('state.json',JSON.stringify(r.state,null,1)+'\n');
  console.log(`${count(pages.size-closed.length,'page')} out of ${pages.size} read, ${count(all.filter(x=>x.labels).length,'price')} out of ${all.length} followed, ${r.changed.length} no longer there, ${count(r.gone.length,'page')} that no longer exist.\nNot read, or only in part:\n${closed.map(u=>`${readings.get(u).why??'in part'}  ${u}`).sort().join('\n')}`);
  report(r,GITHUB_REPOSITORY);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await watch(process.env).catch(e=>{console.log(`::error title=Price check::${e.message}`);process.exitCode=1});
