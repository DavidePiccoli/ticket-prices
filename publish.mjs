// `node publish.mjs` checks the database and writes data.json, for the app, and PRICES.md, for whoever checks the prices by hand.
// .github/workflows/publish.yml starts it at every edit and puts data.json online.
import {execFileSync} from 'node:child_process';
import {appendFileSync,existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {keyOf,prices,ride,target,validate} from './validate.mjs';

// ---------------------------------------------------------------- the list for people: every price and every rule, with the page where they can be checked
const day=s=>new Date(s).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const money=(n,cur='EUR')=>n?n.toLocaleString('en-GB',{style:'currency',currency:cur,minimumFractionDigits:Number.isInteger(n)?0:2}).replace('\u00a0',' '):'free';
export const howMuch=(x,cur)=>(x.about?'about ':'')+(Array.isArray(x.price)?`${money(x.price[0],cur)}, from ${day(x.price[1])} ${money(x.price[2],cur)}`:money(x.price,cur));
// the address GitHub gives to a title inside a page
export const anchor=title=>encodeURIComponent(title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s/g,'-'));
const cell=s=>s.replaceAll('|','\\|'), link=(text,url)=>`[${text}](${url.replaceAll('(','%28').replaceAll(')','%29')})`;

// Who looks after a price, and why: the daily check writes in its memory how it went, see watch.mjs.
function followed(x,memory){
  const{url,text,remind}=target(x), elsewhere=url!==x.url, page=elsewhere?link('this page',url):'the page', words=text&&`“${cell(text.join('”, “').replaceAll(' | ','” or “'))}”`;
  if(!memory)return[HAND,'the check hasn’t looked for it yet'];
  if(memory.since)return[MISSING,`missing since ${day(memory.since)}`];
  if(memory.labels&&words)return remind?[PART,`${page} still says ${words}, but it may be out of date`]:[YES,`${page} still says ${words}`];
  if(memory.labels)return remind?[PART,`it’s on ${page}, which may be out of date`]:[YES,elsewhere&&link('here',url)];
  return[HAND,{absent:words?`the words ${words} aren’t on ${page}`:`that amount isn’t on ${page}`,about:'it’s approximate, or free: there’s no amount to look for',forbidden:`the website asks programs not to read ${page}`,
    refused:'the website turns programs away',unreachable:`${page} doesn’t open for the program`,gone:`${page} no longer exists`}[memory.why]];
}
const MISSING='**To check:**', YES='✓', PART='**In part:**', HAND='**By hand:**', DOUBT='**Worth checking:**';
// one line for each: “✓ price, 48 hours” and “By hand: transfers”
const lines=things=>[MISSING,YES,PART,HAND].map(who=>[who,things.filter(x=>x.who===who).map(x=>x.what+(x.why?` (${x.why})`:''))]).filter(([,l])=>l.length).map(([who,l])=>`${who} ${l.join(', ')}`);
export function list({cities},repo,state={}){
  const all=cities.map(c=>{
    const memory=x=>state.prices?.[`${c.id}/${x.key}`], kept=new Set(prices(c).filter(x=>memory(x)?.labels&&!target(x).remind).map(x=>keyOf(target(x)))); // the pages that are kept up to date, as far as we know
    const part=p=>{const m=state.rules?.[`${c.id}/${p.key}`];return{what:p.says,rule:1,...!m?.labels?{who:HAND}:m.since?{who:MISSING,why:`missing since ${day(m.since)}`}:{who:kept.has(m.url)?YES:PART}}};
    const one=ride(c).points.map(part), rows=prices(c).map(x=>{const[who,why]=followed(x,memory(x));return{x,things:[{what:'price',who,why},...x.points.map(part)]}});
    return{c,one,rows,things:[...one,...rows.flatMap(r=>r.things)]};
  }), things=all.flatMap(r=>r.things), some=(l,who)=>l.filter(x=>x.who===who).length, amounts=things.filter(x=>!x.rule), rules=things.filter(x=>x.rule);
  const count=(n,one,many=one+'s')=>`${n} ${n===1?one:many}`, sentence=([text,url,label])=>text+(url?' '+link(label,url):'');
  return`# Prices and rules

${state.checked?`**Last automatic check: ${day(state.checked)}.** There’s one every day, sometimes a few hours late. If this date is more than two days old, it has stopped`:'**The automatic check hasn’t run yet.** To start it'}: open [Check prices](https://github.com/${repo}/actions/workflows/watch.yml) and tap **Run workflow**.

**What you need to check.** The first time you look at a city, compare everything it says with the official pages: tap a price to open one. After that, look for these words:

- ${HAND} a program can’t check it. Usually the official page doesn’t say it clearly, or it’s about the airport or who can use the ticket. That’s ${count(some(things,HAND),'thing')} in ${count(all.filter(r=>some(r.things,HAND)).length,'city','cities')}.
- ${PART} a program looks at it, but on a page that may be out of date.
- ${MISSING} it was on the official page and it’s no longer there. It may have changed. You get an email about it.
- ${DOUBT} something that wasn’t certain when it was written. The app says it too.

For the prices that are by hand or in part you get a reminder every three months. For the rest, once a year is enough.

**✓** means that a program looks at it every day, and lets you know if it changes: ${count(some(amounts,YES),'price')} out of ${amounts.length} and ${count(some(rules,YES),'part of the rules','parts of the rules')} out of ${rules.length}. When a price changes, read the rule of that ticket again too.

To correct something, tap **edit** next to the city: the app has it within about ten minutes. This page is written again at every edit.

${cities.map(c=>`[${c.name}](#${anchor(c.name)})`).join(' · ')}

${all.map(({c,one,rows})=>[`## ${c.name}`,
    `Last checked: ${day(c.checked)} · [edit](https://github.com/${repo}/edit/main/cities/${c.id}.json)`,
    c.free&&`Free: ${sentence([c.free.note,c.free.url,'open'])}`,
    c.ride&&[c.ride,...lines(one)].join('<br>'),`Where to buy: ${c.where}`,
    ['| Ticket and rule | Price | Checked every day |','|:--|:--|:--|',
      ...rows.map(({x,things})=>`| **${cell(x.name)}**${x.rule?`<br>${cell(x.rule)}`:''} | ${link(howMuch(x,c.cur),x.url)} | ${lines(things).join('<br>')} |`)].join('\n'),
    ...[c.more,c.tip].filter(Boolean).map(v=>`Also in the app: ${sentence(v)}`),
    c.doubt&&`${DOUBT} ${c.doubt}`].filter(Boolean).join('\n\n')).join('\n\n')}
`;
}

// ---------------------------------------------------------------- publishing
function publish({NOW,GITHUB_REPOSITORY,GITHUB_STEP_SUMMARY}){
  const read=f=>readFileSync(f,'utf8'), summary=t=>GITHUB_STEP_SUMMARY&&appendFileSync(GITHUB_STEP_SUMMARY,t+'\n');
  const git=(...a)=>execFileSync('git',a,{encoding:'utf8'}).trim();
  const previous=existsSync('data.json')?JSON.parse(read('data.json')):null, last=git('log','-1','--format=%H','--','data.json');
  const confirmed=file=>/\bconfirmed\b/i.test(git('log','--format=%B',...last?[last+'..HEAD']:[],'--',file)); // in the descriptions written since the last time
  const cities=Object.fromEntries(readdirSync('cities').filter(f=>f.endsWith('.json')).map(f=>[f,read('cities/'+f)]));
  const{errors,data}=validate({cities,rates:read('rates.json'),updated:NOW||new Date().toISOString(),previous,confirmed});
  if(errors.length){
    for(const{file,line,text}of errors)console.log(`::error file=${file}${line?',line='+line:''}::${text.replaceAll('%','%25')}`);
    summary(`## The prices have not been published\n\n${errors.map(({file,line,text})=>`- **${file}**${line?`, line ${line}`:''}: ${text}`).join('\n')}\n\nThe app goes on showing the prices it had before. Correct the file and save it again.`);
    return 1;
  }
  if(previous&&isDeepStrictEqual({...data,updated:''},{...previous,updated:''}))data.updated=previous.updated; // nothing new: phones have nothing to download
  writeFileSync('data.json',JSON.stringify(data)+'\n');
  writeFileSync('PRICES.md',list(data,GITHUB_REPOSITORY,existsSync('state.json')?JSON.parse(read('state.json')):undefined));
  const count=(n,one,many)=>`${n} ${n===1?one:many}`, done=`${count(data.cities.length,'city','cities')} and ${count(data.cities.flatMap(prices).length,'price','prices')}`;
  console.log(done);summary(`## Prices published\n\n${done}. People who open the app see them within about ten minutes.`);
  return 0;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.exitCode=publish(process.env);
