// `node answer.mjs` does what a reply to the new prices says: it writes the accepted ones in cities/ and remembers the rejected ones in rejected.json.
// Replying to the email writes a comment on GitHub, and .github/workflows/answer.yml starts this program at every comment.
// It only understands “yes”, “no” and numbers. The prices come from the memory of the daily check, never from the reply.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {ASK,TEST,github as gh,latest,marked,offers,rowsIn} from './ask.mjs';
import {howMuch,link,mistakes} from './publish.mjs';
import {straighten} from './validate.mjs';

// ---------------------------------------------------------------- understanding the reply
const WORDS={yes:'yes y yep ok okay accept accepted si accetto accetta',no:'no nope reject rejected rifiuto rifiuta',
  '':'and all to the for number numbers please thanks e a i il le per tutti tutte numero numeri grazie'}; // words that add nothing
const meaning=word=>Object.keys(WORDS).find(k=>WORDS[k].split(' ').includes(word));
// Gives “yes” or “no” for the numbers that are waiting, or nothing if it isn't clear. A word without numbers is for all the ones that aren't mentioned.
// An email also brings along a signature and the text it replies to: it stops at the first line that has something else in it.
export function understood(text,waiting){
  let said=[];
  for(const line of text.normalize('NFD').toLowerCase().split(/\r?\n/)){ // NFD: “sì” becomes “si” and an accent, which isn't a letter
    const words=[...line.matchAll(/(\d+)\s*[-–]\s*(\d+)|(\d+)|(\p{L}+)/gu)].map(([,from,to,n,word])=>word?meaning(word):[+(from??n),+(to??n)]);
    if(words.includes(undefined)||/^\s*>/.test(line))break;
    said.push(...words.filter(Boolean));
  }
  if(Array.isArray(said[0]))said.reverse(); // “1 yes, 2 no”
  if(typeof said[0]!=='string')return null;
  const groups=[], answers={};
  for(const x of said)if(typeof x==='string')groups.push([x]);else groups.at(-1).push(x);
  for(const[word,...numbers]of groups)for(const[from,to]of numbers){
    if(from>to||!waiting.includes(from)||!waiting.includes(to))return null;
    for(let n=from;n<=to;n++){if((answers[n]??=word)!==word)return null}
  }
  const others=new Set(groups.filter(g=>g.length===1).map(([word])=>word));
  if(others.size>1)return null;
  for(const word of others)for(const n of waiting)answers[n]??=word;
  return waiting.some(n=>answers[n])?answers:null;
}

// ---------------------------------------------------------------- writing a price in the file of a city
// a planned increase keeps its day: before it the page already says what the ticket will cost, unless that day is still far
export const updated=(price,n,today)=>{
  if(!Array.isArray(price)||today>=price[1])return n;
  const[before,day,after]=price;if(Date.parse(day)-Date.parse(today)<=30*864e5)return[before,day,n];
  return(n-after)*(after-before)>=0?n:[n,day,after]; // it may also come before its day
};
// Where the value at the end of this path is written: only that gets replaced, the rest of the file stays as people have written it.
// If somebody has written a field twice the last one counts, like in JSON.parse.
function spot(text,path){
  const open=[];let found; // open: the blocks and the lists we are in, each with its field or its position
  for(const{0:t,index}of text.matchAll(/"(?:[^"\\]|\\.)*"|[^\s"{}[\],:]+|[{}[\],]/g)){
    const top=open.at(-1), end=index+t.length;
    if(t===','){top.key=top.list?top.key+1:undefined;continue}
    if(t==='}'||t===']'){open.pop();if(found?.length===1&&open.length===path.length)found.push(end);continue}
    if(top&&top.key===undefined){top.key=JSON.parse(t);continue}
    const here=open.length===path.length&&path.every((k,i)=>open[i].key===k);
    if(here)found=[index];
    if(t==='{'||t==='[')open.push({list:t==='[',key:t==='['?0:undefined});else if(here)found.push(end);
  }
  return found;
}
export function written(text,key,price){
  const c=JSON.parse(straighten(text)), in_=(k,f)=>[k,c[k].findIndex(f),'price'];
  const path=key.startsWith('tap.')?key.split('.'):key.startsWith('air.')?in_('air',x=>'air.'+x.name===key):in_('items',x=>x.id===key);
  const number=n=>Number.isInteger(n)?String(n):n.toFixed(2), [start,end]=spot(text,path);
  return text.slice(0,start)+(Array.isArray(price)?`[${number(price[0])}, "${price[1]}", ${number(price[2])}]`:number(price))+text.slice(end);
}

// ---------------------------------------------------------------- doing it
const git=(...a)=>execFileSync('git',a,{encoding:'utf8',stdio:['ignore','pipe','inherit']});
const BOT=['-c','user.name=github-actions[bot]','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com'];
// rows: the ones with an answer. Gives them back with what to say about each one, and the files that have to change.
function decide(rows,{files,data,state},repo,today){
  const waiting=offers(data,state), change={}, rejected={...state.rejected};
  const done=rows.map(r=>{
    const x=waiting.find(x=>x.row===r.text), name=x&&`**${x.city}**, ${x.ticket.name}: `;
    if(!x)return{...r,answer:'old',says:r.text.split(' · ')[0]}; // corrected in the meantime, or its page has changed again
    if(r.answer==='no'){
      rejected[`${x.id}/${x.ticket.key}`]=today;change['rejected.json']=JSON.stringify(rejected,null,1)+'\n';
      return{...r,city:x.city,says:`${name}${howMuch(x.ticket,x.cur)} · ${link('edit',`https://github.com/${repo}/edit/main/cities/${x.id}.json`)}`};
    }
    const file=`cities/${x.id}.json`, price=updated(x.ticket.price,x.now,today);
    change[file]=written(change[file]??files[x.id+'.json'],x.ticket.key,price);
    return{...r,city:x.city,says:name+howMuch({...x.ticket,price},x.cur)};
  });
  return{done,change};
}
function save(rows,repo,now){
  for(let tries=1;;tries++){
    git('fetch','-q','origin','main');git('reset','-q','--hard','FETCH_HEAD'); // from what is there now: two replies can arrive together
    const found=latest(now);if(found.errors.length)return found; // nothing can go online until somebody corrects them
    const{done,change}=decide(rows,found,repo,now.slice(0,10));
    if(!Object.keys(change).length)return{done};
    for(const f in change)writeFileSync(f,change[f]);
    const after=latest(now);if(after.errors.length)return after;
    const cities=[...new Set(done.map(r=>r.city).filter(Boolean))];
    git('add','-A');git(...BOT,'commit','-qm',`New prices ${done.some(r=>r.answer==='yes')?'accepted':'rejected'}: ${cities.length>3?cities.length+' cities':cities.join(', ')}`);
    try{git('push','-q','origin','HEAD:main')}catch(e){if(tries===5)throw e;continue}
    gh('workflow','run','publish.yml'); // a push made by a program doesn't start it
    return{done};
  }
}
function reply({GITHUB_EVENT_PATH,GITHUB_REPOSITORY:repo,NOW}){
  const{issue,comment}=JSON.parse(readFileSync(GITHUB_EVENT_PATH,'utf8')), number=String(issue.number), test=issue.title===TEST;
  if(issue.user.login!=='github-actions[bot]'||!test&&issue.title!==ASK)return;
  if(!['OWNER','COLLABORATOR'].includes(comment.author_association))return; // only the owner of the repository and the people they have invited
  const text=()=>gh('issue','view',number,'--json','body','--jq','.body').trimEnd(), say=what=>gh('issue','comment',number,'--body',what);
  const waiting=body=>rowsIn(body).filter(r=>!r.done), numbers=l=>`Still waiting for an answer: ${l.map(r=>r.n).join(', ')}.`;
  const open=waiting(text()), answers=understood(comment.body,open.map(r=>r.n));
  if(!open.length)return say('There’s nothing left to decide here.');
  if(!answers)return say(`I didn’t understand, so nothing has changed. Reply with \`yes\` or \`no\`. To choose, write the numbers: \`yes 1, no 2\`. ${numbers(open)}`);

  const rows=open.filter(r=>answers[r.n]).map(r=>({...r,answer:answers[r.n]}));
  const{done,errors}=test?{done:rows.map(r=>({...r,says:r.text.split(' · ')[0]}))}:save(rows,repo,NOW||new Date().toISOString());
  if(!done)return say(`**Nothing has changed**, because there’s a mistake in the files:\n\n${mistakes(errors)}\n\nCorrect it, then reply again.`);
  const body=marked(text(),Object.fromEntries(done.map(r=>[r.n,r.answer]))), left=waiting(body); // read again: another reply may have arrived
  gh('issue','edit',number,'--body',body);
  const part=(answer,title,after='')=>{const l=done.filter(r=>r.answer===answer);return l.length&&`${title}\n\n${l.map(r=>'- '+r.says).join('\n')}${after}`};
  const what=[test&&'**The test worked, and nothing has changed in the app.** With a real email this would have happened:',
    part('yes',test?'**Accepted:**':'**Accepted**, in the app within about ten minutes:'),
    part('no',test?'**Rejected:**':'**Rejected**, the app still says:',test?'':'\n\nIf the right price is another one, tap **edit** and correct it.'),
    part('old','**No longer needed:** somebody has already corrected these prices, or their page has changed again.'),
    left.length&&numbers(left)].filter(Boolean).join('\n\n');
  if(left.length)say(what);else gh('issue','close',number,'--comment',what);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)reply(process.env);
