// `node publish.mjs` checks the database and writes data.json, for the app, and PRICES.md, for whoever checks the prices by hand.
// .github/workflows/publish.yml starts it at every edit and puts data.json online.
import {execFileSync} from 'node:child_process';
import {appendFileSync,existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {prices,target,validate} from './validate.mjs';

// ---------------------------------------------------------------- the list for people: every price and every rule, with the page where they can be checked
const day=s=>new Date(s).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const money=(n,cur='EUR')=>n?n.toLocaleString('en-GB',{style:'currency',currency:cur,minimumFractionDigits:Number.isInteger(n)?0:2}).replace('\u00a0',' '):'free';
export const howMuch=(x,cur)=>(x.about?'about ':'')+(Array.isArray(x.price)?`${money(x.price[0],cur)}, from ${day(x.price[1])} ${money(x.price[2],cur)}`:money(x.price,cur));
// the address GitHub gives to a title inside a page
export const anchor=title=>encodeURIComponent(title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s/g,'-'));
const cell=s=>s.replaceAll('|','\\|'), link=(text,url)=>`[${text}](${url.replaceAll('(','%28').replaceAll(')','%29')})`;

// what the daily check says about a price, see watch.mjs
function followed(x,memory){
  const{url,text,remind}=target(x), elsewhere=url!==x.url, page=elsewhere?link('this page',url):'the page', words=text&&`“${cell(text.join('”, “').replaceAll(' | ','” or “'))}”`;
  if(!memory)return'Not yet';
  if(memory.since)return`To check: missing since ${day(memory.since)}`;
  if(memory.labels&&words)return remind?`In part: ${page} still says ${words}, but it may be out of date`:`✓ ${page} still says ${words}`;
  if(memory.labels)return remind?`In part: it’s still on ${page}, which may be out of date`:'✓'+(elsewhere?' '+link('here',url):'');
  return'No: '+{absent:words?`the words ${words} aren’t on ${page}`:`that amount isn’t on ${page}`,about:'it’s approximate, or free: there’s no amount to look for',forbidden:`the website asks programs not to read ${page}`,
    refused:'the website turns programs away',unreachable:`${page} doesn’t open for the program`,gone:`${page} no longer exists`}[memory.why];
}
export function list({cities},repo,state={}){
  const rows=cities.map(c=>prices(c).map(x=>{
    const seen=x.points.map(p=>({...p,...state.rules?.[`${c.id}/${p.key}`]})).filter(p=>p.labels); // the parts of its rule that the daily check has found
    return{x,price:followed(x,state.prices?.[`${c.id}/${x.key}`]),there:seen.filter(p=>!p.since),missing:seen.filter(p=>p.since)};
  })), all=rows.flat(), total=l=>l.flat().length;
  const count=(n,one,of)=>`${n} ${one}${n===1?'':'s'} out of ${of}`, sentence=([text,url,label])=>text+(url?' '+link(label,url):'');
  return`# Prices and rules

${state.checked?`**Last automatic check: ${day(state.checked)}.** There’s one every day, sometimes a few hours late. If this date is more than two days old, it has stopped`:'**The automatic check hasn’t run yet.** To start it'}: open [Check prices](https://github.com/${repo}/actions/workflows/watch.yml) and tap **Run workflow**.

Tap a price to open its official page. To correct a price or a rule, tap **edit** next to the city: the app has it within about ten minutes. This page is written again at every edit.

In the last column:

- **✓** means that a program looks at that price every day, and lets you know if it changes: ${count(all.filter(r=>r.price.startsWith('✓')).length,'price',all.length)}.
- **✓ rule** means that it does the same with a part of the rule: how long the ticket lasts, an amount, or what the page says about transfers. That’s ${count(total(all.map(r=>r.there)),'part',total(all.map(r=>r.x.points)))}.
- **In part** means that the price is on a page that may be out of date: every three months the program also asks you to have a look.

Only a person can check the rest: the prices without a ✓, and the parts of the rules it doesn’t follow, like the airport and who can buy a ticket.

${cities.map(c=>`[${c.name}](#${anchor(c.name)})`).join(' · ')}

${cities.map((c,i)=>[`## ${c.name}`,
    `Last checked: ${day(c.checked)} · [edit](https://github.com/${repo}/edit/main/cities/${c.id}.json)`,
    c.free&&`Free: ${sentence([c.free.note,c.free.url,'open'])}`,
    c.ride,`Where to buy: ${c.where}`,
    ['| Ticket and rule | Price | Checked every day |','|:--|:--|:--|',
      ...rows[i].map(({x,price,there,missing})=>`| **${cell(x.name)}**${x.rule?`<br>${cell(x.rule)}`:''} | ${link(howMuch(x,c.cur),x.url)} | ${[price,
        ...there.length?[`✓ rule: ${there.map(p=>p.says).join(', ')}`]:[],...missing.map(p=>`To check: ${p.says} missing since ${day(p.since)}`)].join('<br>')} |`)].join('\n'),
    ...[c.more,c.tip].filter(Boolean).map(v=>`Also in the app: ${sentence(v)}`),
    c.doubt&&`To verify: ${c.doubt}`].filter(Boolean).join('\n\n')).join('\n\n')}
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
