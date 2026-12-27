// `node ask.mjs` writes on GitHub the new prices read by the daily check, to be accepted or rejected. GitHub sends them by email, and answer.mjs does what the reply says.
// .github/workflows/watch.yml starts it after the daily check. `node ask.mjs test` sends some made-up prices, that change nothing.
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {howMuch,link} from './publish.mjs';
import {priceMemory,prices,target,validate} from './validate.mjs';

export const ASK='New prices: yes or no?', TEST='Test: new prices, yes or no?';
// The new prices that are waiting for a decision: the old one has been missing from its page for two days, and there's another amount in its place.
// "row" is what people read, and it's also how a reply finds the price again: nobody can accept something different from what they have read.
export const offers=({cities},state)=>cities.flatMap(c=>prices(c).flatMap(x=>{
  const m=priceMemory(state,c,x), t=target(x);
  if(!m?.sure||!m.now)return[];
  const pages=[link(x.unofficial?'page, not official':'official page',x.url),...t.url===x.url?[]:[link('the page the program read',t.url)]].join(' · ')+(t.link?`, then “${t.link}”`:'');
  return[{id:c.id,city:c.name,cur:c.cur,ticket:x,now:m.now,row:`**${c.name}**, ${x.name}: ${howMuch(x,c.cur)} → **${howMuch({...x,price:m.now},c.cur)}** · ${pages}`}];
}));

// ---------------------------------------------------------------- the text of the notice, one numbered row for each price. The numbers never change, so an old email can be answered too.
export const question=rows=>`${rows.length>1?'These prices have':'This price has'} changed on the official page. Open the page to check, then reply to this email.

${rows.map((r,i)=>`${i+1}. ${r}`).join('\n')}

**How to reply**

${rows.length>1?`- \`yes\` accepts all the new prices, \`no\` rejects them all.
- To choose, write the numbers: \`yes 1, no 2\`.`:'- `yes` accepts the new price, `no` rejects it.'}
- If a new price is right but starts later, reply on that day.

Nothing changes until you reply. The app has the prices you accept within about ten minutes; the ones you reject stay as they are. Write only this: everybody can read the replies, like the rest of this page.`;
const MARKS={yes:'✅ Accepted: ',no:'❌ Rejected: ',old:'➖ No longer needed: '};
export const rowsIn=body=>body.split(/\r?\n/).flatMap(line=>{const[,n,text]=line.match(/^(\d+)\. (.*)$/)??[];return n?[{n:+n,text,done:Object.values(MARKS).some(m=>text.startsWith(m))}]:[]});
// what: for each number, what has been decided
export const marked=(body,what)=>{
  const open=new Set(rowsIn(body).filter(r=>!r.done).map(r=>r.n));
  return body.split(/\r?\n/).map(line=>line.replace(/^(\d+)\. /,(start,n)=>start+(open.has(+n)&&MARKS[what[n]]||''))).join('\n');
};

// ---------------------------------------------------------------- the notices on GitHub
export const github=(...a)=>execFileSync('gh',a,{encoding:'utf8'});
const send=(title,body,repo,gh)=>gh('issue','create','--title',title,'--body',`${body}\n\nFor @${repo.split('/')[0]}`); // the name makes GitHub send them an email with the whole text
export function ask(data,state,repo,gh=github){
  const now=offers(data,state), asked=new Set;
  for(const{number,title,body}of JSON.parse(gh('issue','list','--app','github-actions','--limit','200','--json','number,title,body'))){
    if(title!==ASK)continue;
    const open=rowsIn(body).filter(r=>!r.done), old=open.filter(r=>!now.some(x=>x.row===r.text));
    for(const r of open)asked.add(r.text);
    if(old.length)gh('issue','edit',String(number),'--body',marked(body,Object.fromEntries(old.map(r=>[r.n,'old']))));
    if(old.length===open.length)gh('issue','close',String(number),'--comment','There’s nothing left to decide here.');
  }
  const fresh=now.filter(x=>!asked.has(x.row));
  if(fresh.length)send(ASK,question(fresh.map(x=>x.row)),repo,gh);
}

// The prices and the memory of the daily check as they are in this moment: somebody may have corrected something while it was reading the pages.
// If there's a mistake in a file (errors) it gives the prices that are online.
export function latest(now=new Date().toISOString()){
  const read=f=>existsSync(f)?JSON.parse(readFileSync(f,'utf8')):{}, files=Object.fromEntries(readdirSync('cities').filter(f=>f.endsWith('.json')).map(f=>[f,readFileSync('cities/'+f,'utf8')]));
  const{errors,data}=validate({cities:files,rates:readFileSync('rates.json','utf8'),updated:now});
  return{files,errors,data:data??read('data.json'),state:{prices:{},...read('state.json'),rejected:read('rejected.json')}};
}

// two made-up questions, to see whether the emails arrive and the replies work
const EXAMPLE=[['Rome','BIT','€1.50','€1.60','https://www.atac.roma.it/en/tickets-and-passes/bit'],['Oslo','Single ticket, zone 1','NOK 46','NOK 48','https://ruter.no/en/about-our-tickets/single-ticket']]
  .map(([city,ticket,old,price,page])=>`**${city}**, ${ticket}: ${old} → **${price}** · ${link('official page',page)}`);
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const{GITHUB_REPOSITORY:repo,NOW}=process.env;
  if(process.argv[2]==='test')send(TEST,`**This is only a test: the new prices are made up, and whatever you reply nothing changes in the app.** The real emails look like this:\n\n${question(EXAMPLE)}`,repo,github);
  else{const{data,state}=latest(NOW);ask(data,state,repo)}
}
