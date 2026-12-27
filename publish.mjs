// `node publish.mjs` checks the database and writes data.json, for the app, and PRICES.md, for whoever checks the prices by hand.
// .github/workflows/publish.yml starts it at every edit and puts data.json online.
import {execFileSync} from 'node:child_process';
import {appendFileSync,existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {keyOf,numbersIn,priceMemory,prices,ride,sentences,target,validate} from './validate.mjs';

// ---------------------------------------------------------------- the list for people: in every city a table with the tickets, their prices and what somebody has to check, and why
const day=s=>new Date(s).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const money=(n,cur='EUR')=>n?n.toLocaleString('en-GB',{style:'currency',currency:cur,minimumFractionDigits:Number.isInteger(n)?0:2}).replace('\u00a0',' '):'free';
export const howMuch=(x,cur)=>(x.about?'about ':'')+(Array.isArray(x.price)?`${money(x.price[0],cur)}, from ${day(x.price[1])} ${money(x.price[2],cur)}`:money(x.price,cur));
// the address GitHub gives to a title inside a page
export const anchor=title=>encodeURIComponent(title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s/g,'-'));
export const link=(text,url)=>`[${text}](${url.replaceAll('(','%28').replaceAll(')','%29')})`;
const cell=s=>s.replaceAll('|','\\|'), and=l=>[l.slice(0,-1).join(', '),l.at(-1)].filter(Boolean).join(' and ');

// Why somebody has to check something, in whole sentences. The daily check writes in its memory how it went, see watch.mjs: if it follows something on a page that's kept up to date, there's no reason.
const NOT_YET='The program hasn’t looked for this yet.', SHUT={refused:'doesn’t let programs in',forbidden:'asks programs not to read it',unreachable:'doesn’t open for the program',gone:'no longer exists'};
const own=x=>x.unofficial?'page':'official page', where=(x,url)=>url===x.url?`the ${own(x)}`:link('another page',url), closed=(x,why)=>`The ${own(x)} ${SHUT[why]}.`;
const address=key=>key.split(' → ')[0]; // of a page in the memory of the check, without the link that has to be followed there
function found(x,m,url,sure,shut,words){ // m: what the check remembers of it. shut: why it can't read the page of the ticket
  const page=where(x,url), elsewhere=url!==x.url;
  if(m.now)return`On ${page} it’s been ${m.now} since ${day(m.since)}. ${m.sure?'Reply to the email to accept it or reject it.':'If it’s still like that at the next check, you’ll get an email.'}`;
  if(m.since)return`This was on ${page}, but it’s been missing since ${day(m.since)}. It may have changed.`;
  if(sure)return'';
  return(elsewhere&&shut?closed(x,shut)+' ':'')+(words?`The program only checks that ${page} still says ${words}, and that page may be out of date.`
    :elsewhere?`The program only finds this on ${page}, which may be out of date.`:`The ${own(x)} may be out of date, so the program can’t be sure.`);
}
function whyPrice(x,m,shut,gone){ // gone: the page that no longer exists, if there's one
  const{url,text,remind}=target(x), words=text?.map(t=>`“${t.replaceAll(' | ','” or “')}”`).join(', ');
  if(!m)return NOT_YET;
  if(gone===x.url)return closed(x,'gone');
  if(m.labels&&!gone)return found(x,m,url,!remind,shut,words);
  if(m.why==='about')return`It’s ${[x.price].flat()[0]?'approximate':'free'}, so there’s no exact price to look for.`;
  if(m.why==='absent')return words?`The program looks for ${words} on ${where(x,url)} and can’t find it.`:`The program can’t find this price on ${where(x,url)}.`;
  return url===x.url?closed(x,m.why):`The program looks for it on ${where(x,url)}, which ${SHUT[gone?'gone':m.why]}.`;
}
const HAND={airport:'The program can’t understand what the page says about the airport.','who can use it':'The program can’t understand this: every website writes it in its own way.'};
const whyPart=(x,p,m,kept,shut)=>HAND[p.says]??(!m?NOT_YET:m.url?found(x,m,address(m.url),kept.has(m.url),shut):shut?closed(x,shut)
  :p.n?`The program can’t find “${p.says}” on the ${own(x)}${p.unit?': it may be written in another way':''}.`:`The program can’t find anything about transfers next to the price on the ${own(x)}.`);
// what to check: “the price”, “that it lasts 24 hours”, “the €3”; for who can use a ticket there's no short way to say it, so it's the rule itself
const WHAT={transfers:'if transfers are included',airport:'if the airport is included'};
const what=(p,x)=>WHAT[p.says]??(p.hand?`“${sentences(x.rule,p.says)||x.name}”`:p.unit&&numbersIn(x.name).some(n=>n.says===p.says)?`that it lasts ${p.says}`:`the ${p.says}`);

// the kinds of things to check, as the list at the top counts and explains them
const KINDS={
  price:['price','prices','the price of the ticket'],
  duration:['duration','durations','how long it lasts'],
  transfers:['transfer rule','transfer rules','whether transfers are included'],
  airport:['airport rule','airport rules','whether it’s valid for the airport'],
  'who can use it':['rule on who can use it','rules on who can use it','who can use it, for example one person only, or only with a personal card'],
  amount:['other amount','other amounts','another amount written in the rule, like the price of the paper ticket in Vienna'],
  free:['rule on free travel','rules on free travel','whether public transport is still free'],
  doubt:['doubt','doubts','a doubt about the city, which you find above its table under “Worth checking”']};
const count=(n,one,many)=>`${n} ${n===1?one:many}`, kind=p=>p.unit?'duration':p.n?'amount':p.says;

// The rows of the table of a city: name and rule, price with its page, what somebody has to check: [what, why, whether it has gone from its page, its kind].
function rows(c,state={}){
  const all=prices(c), part=p=>state.rules?.[`${c.id}/${p.key}`];
  // a price that somebody has corrected or rejected since the last check is already up to date here
  const memory=x=>{const m=priceMemory(state,c,x);return m?.now?{...m,now:howMuch({...x,price:m.now},c.cur)}:m??(state.prices?.[`${c.id}/${x.key}`]&&{why:'absent'})};
  const kept=new Set(all.filter(x=>memory(x)?.labels&&!target(x).remind).map(x=>keyOf(target(x)))); // the pages that are kept up to date, as far as we know
  const page=u=>state.pages?.[u], open=[...kept].map(address), shut=x=>open.includes(x.url)?undefined:page(x.url)?.why; // where a price is followed the page isn't closed, even if today it didn't open
  const checks=(x,parts)=>parts.map(p=>[what(p,x),whyPart(x,p,part(p),kept,shut(x)),part(p)?.since,kind(p)]).filter(([,why])=>why);
  // what counts as one ride has no page of its own. It opens where the program has found all of it, or else the page of the ticket that says the same things; the one of a card comes last, because it often only says how to pay
  const one=ride(c), seen=one.points.map(p=>part(p)?.url), same=x=>x.points.filter(p=>one.points.some(q=>q.says===p.says)).length, card=x=>x.key.startsWith('tap.');
  const about=all.filter(x=>x.ride).sort((a,b)=>same(b)-same(a)||seen.includes(b.url)-seen.includes(a.url)||card(a)-card(b))[0]??all[0], trip={...about,name:'',rule:c.ride,...seen.every(u=>kept.has(u))&&seen.length&&{url:address(seen[0])}};
  return[
    c.free&&{text:`**Free:** ${c.free.note}`,price:link('open the page',c.free.url),checks:[['if it’s still free','There’s no price here for the program to look for.',undefined,'free']]},
    one.points.length&&about&&{text:c.ride.replace(/^One ride:/,'**One ride:**'),price:link('open the page',trip.url),checks:checks(trip,one.points)},
    ...all.map(x=>{
      const lost=[x.url,target(x).url].find(u=>page(u)?.since), why=whyPrice(x,memory(x),shut(x),lost);
      return{text:`**${x.key.startsWith('air.')?'Airport: ':''}${x.name}**${x.rule?`<br>${x.rule}`:''}`,price:link(howMuch(x,c.cur),x.url),
        checks:[...why?[['the price',why,lost||memory(x)?.since,'price']]:[],...checks(x,x.points)]};
    })].filter(Boolean);
}
// the same reason is written once: “Check the price and that it lasts 24 hours.”
const last=checks=>[...Map.groupBy(checks,([,why])=>why)].map(([why,l])=>`**Check${l.some(([,,gone])=>gone)?' now:':''} ${and(l.map(([what])=>what))}.** ${why}`).join('<br>')||'✓ Nothing to check';
export function list({cities},repo,state={}){
  const sentence=([text,url,label])=>text+(url?' '+link(label,url):'');
  const all=cities.map(c=>{const l=rows(c,state);return{c,l,todo:[...l.flatMap(x=>x.checks),...c.doubt?[[c.doubt,'',undefined,'doubt']]:[]]}});
  const left=all.filter(r=>r.todo.length), done=all.filter(r=>!r.todo.length), things=all.flatMap(r=>r.todo), name=r=>`[${r.c.name}](#${anchor(r.c.name)})`;
  const sorted=todo=>{ // “(1 price, 2 durations)”
    const now=todo.filter(([,,gone])=>gone).length, l=Object.keys(KINDS).map(k=>[todo.filter(([,,,is])=>is===k).length,...KINDS[k]]).filter(([n])=>n);
    return`(${l.map(x=>count(...x).replace(' ','\u00a0')).join(', ')})${now?`, **${now} to check now**`:''}`;
  };
  return`# Prices and rules

${state.checked?`**Last automatic check: ${day(state.checked)}.** There’s one every day, sometimes a few hours late. If this date is more than two days old, it has stopped`:'**The automatic check hasn’t run yet.** To start it'}: open [Check prices](https://github.com/${repo}/actions/workflows/watch.yml) and tap **Run workflow**.

Every day a program opens the official pages and looks for what the app says: the prices, how long the tickets last, the transfers. It can’t check everything, so the last column of each table says what’s left for you:

- **Check…** is something to compare with the official page. The sentence after it says why the program can’t do it.
- **✓ Nothing to check** means that the program looks at it every day. If something changes you get an email, with the new price to accept or reject.
- **Check now** means that something is no longer on its page, so it may have changed. You only see this when it happens.

How to check a ticket:

1. Tap the price: its page opens.
2. Look on that page for what’s in bold in the last column, and compare it with what’s written here.
3. If something is different, come back here, tap **edit** above the table and correct it. The app has it within about ten minutes.
4. When you have finished a city, tap **edit** and put today’s date in \`"checked"\`, even if everything was right.

How often:

- **The first time** compare every row, also the ones with ✓: the program sees that a price is on the page, but it can’t tell if it’s the price of that ticket.
- **After that** only do what the last column says: the prices every three months, when an email reminds you, the rest once a year.

${[left.length&&`**To check: ${count(things.length,'thing','things')} in ${count(left.length,'city','cities')}** ${sorted(things)}`,left.map(r=>`- ${name(r)}: **${r.todo.length}** ${sorted(r.todo)}`).join('\n'),
    done.length&&`Nothing to check in ${and(done.map(name))}.`,left.length&&`In brackets:\n\n${Object.values(KINDS).map(([one,,means])=>`- **${one}**: ${means}.`).join('\n')}`].filter(Boolean).join('\n\n')}

${all.map(({c,l})=>[`## ${c.name}`,
    `Last checked: ${day(c.checked)} · [edit](https://github.com/${repo}/edit/main/cities/${c.id}.json)`,
    !ride(c).points.length&&c.ride,`Where to buy: ${c.where}`,c.doubt&&`**Worth checking:** ${c.doubt}`,
    ['| Ticket and rule | Price | What you need to check, and why |','|:--|:--|:--|',...l.map(x=>`| ${[x.text,x.price,last(x.checks)].map(cell).join(' | ')} |`)].join('\n'),
    ...[c.more,c.tip].filter(Boolean).map(v=>`Also in the app: ${sentence(v)}`)].filter(Boolean).join('\n\n')).join('\n\n')}
`;
}

// ---------------------------------------------------------------- publishing
export const mistakes=errors=>errors.map(({file,line,text})=>`- **${file}**${line?`, line ${line}`:''}: ${text} · ${link('edit',`https://github.com/${process.env.GITHUB_REPOSITORY}/edit/main/${file}`)}`).join('\n');
function publish({NOW,GITHUB_REPOSITORY,GITHUB_STEP_SUMMARY}){
  const read=f=>readFileSync(f,'utf8'), summary=t=>GITHUB_STEP_SUMMARY&&appendFileSync(GITHUB_STEP_SUMMARY,t+'\n');
  const git=(...a)=>execFileSync('git',a,{encoding:'utf8'}).trim();
  const previous=existsSync('data.json')?JSON.parse(read('data.json')):null, last=git('log','-1','--format=%H','--','data.json');
  const confirmed=file=>/\bconfirmed\b/i.test(git('log','--format=%B',...last?[last+'..HEAD']:[],'--',file)); // in the descriptions written since the last time
  const cities=Object.fromEntries(readdirSync('cities').filter(f=>f.endsWith('.json')).map(f=>[f,read('cities/'+f)]));
  const{errors,data}=validate({cities,rates:read('rates.json'),updated:NOW||new Date().toISOString(),previous,confirmed});
  if(errors.length){
    for(const{file,line,text}of errors)console.log(`::error file=${file}${line?',line='+line:''}::${text.replaceAll('%','%25')}`);
    summary(`## The prices have not been published\n\n${mistakes(errors)}\n\nThe app goes on showing the prices it had before. Correct the file and save it again.`);
    return 1;
  }
  if(previous&&isDeepStrictEqual({...data,updated:''},{...previous,updated:''}))data.updated=previous.updated; // nothing new: phones have nothing to download
  writeFileSync('data.json',JSON.stringify(data)+'\n');
  const memory=f=>existsSync(f)?JSON.parse(read(f)):{};
  writeFileSync('PRICES.md',list(data,GITHUB_REPOSITORY,{...memory('state.json'),rejected:memory('rejected.json')}));
  const done=`${count(data.cities.length,'city','cities')} and ${count(data.cities.flatMap(prices).length,'price','prices')}`;
  console.log(done);summary(`## Prices published\n\n${done}. People who open the app see them within about ten minutes.`);
  return 0;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.exitCode=publish(process.env);
