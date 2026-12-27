import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ASK,TEST,offers,question,rowsIn} from './ask.mjs';
import {understood,updated,written} from './answer.mjs';

// ---------------------------------------------------------------- understanding the reply
const said=(text,waiting=[1,2,3])=>{const r=understood(text,waiting);return r&&['yes','no'].map(w=>`${w} ${waiting.filter(n=>r[n]===w).join(' ')}`.trim()).filter(x=>/\d/.test(x)).join(', ')};
test('a reply can be a word for all the prices, or have their numbers, in English or in Italian',()=>{
  for(const t of['yes','Yes.','YES!','ok','Ok','yes all','accept','sì','Sì','SÌ','Si','Si\u0300','Sí','sì a tutti','tutti sì','accetto','yes 1 2 3','yes 1-3','1-3 yes','1, 2, 3: yes'])assert.equal(said(t),'yes 1 2 3',t);
  for(const t of['no','No','NO.','reject','rifiuto','no a tutti','no 1 – 3'])assert.equal(said(t),'no 1 2 3',t);
  for(const t of['yes 1 3, no 2','Yes 1, 3. No 2.','yes 1 and 3 no 2','sì 1 e 3, no 2','no 2, yes 1 3','1 yes, 2 no, 3 yes','1 yes\n2 no\n3 yes','1. sì\r\n2. no\r\n3. sì','1 3 yes 2 no','no 2, yes','yes, no 2','no 2\nyes','yes 1\n3\nno 2'])assert.equal(said(t),'yes 1 3, no 2',t);
  assert.equal(said('no 2'),'no 2','the others are still waiting');assert.equal(said('yes',[2]),'yes 2');assert.equal(said('yes 12, no 3',[3,12]),'yes 12, no 3');
});
test('what an email adds under the reply doesn’t count',()=>{
  for(const t of['Yes\n\nSent from my iPhone','Yes\n\n-- \nAnna Rossi\n1 High Street','\n\n yes \n\nThanks!','yes\r\n\r\nOn Mon, Dec 28, 2026 at 5:31 AM github-actions[bot] <notifications@github.com> wrote:\r\n\r\n> 1. **Rome**, BIT\r\n> no\r\n','Sì\n\nIl giorno lun 28 dic 2026 alle ore 05:31 github-actions[bot] <\nnotifications@github.com> ha scritto:\n\n> - no rejects them all','Yes\n> no','ok\n\nInviato da iPhone\n\n> Il giorno 28 dic 2026, alle ore 05:31, github-actions[bot] ha scritto:\n>\n> 1'])
    assert.equal(said(t),'yes 1 2 3',t);
  assert.equal(said('yes 1\nno 2 because it’s another ticket'),'yes 1','the second line isn’t clear, so 2 is still waiting');
});
test('if it isn’t clear nothing happens',()=>{
  for(const t of['','I’ll check tomorrow','maybe','yes but 2 is wrong','not 2','yes 4','yes 1 4','yes 0','yes 3-1','yes no','no, yes','yes 1 2, no 2','1 2','1 yes 2','yes 1.60','it’s 1.60','> yes','Hello, yes'])assert.equal(said(t),null,t);
  assert.equal(said('yes 1',[2,3]),null,'1 has already been decided');assert.equal(said('yes',[]),null);
});

// ---------------------------------------------------------------- writing the price in the file of the city
const FILE=`{
  "name": "Rome", "doubt": "The \\"price\\": 1.50 {not here}",
  "tap": {
    "price": 1.50, "cap": 8.50,
    "watch": {"price": {"url": "https://a.it/1", "text": ["1.50"]}}
  },
  "items": [
    {"id": "bit", "price": 1.50, "name": "BIT"},
    {
      "price": 1.50,
      "name": "Night",
      "id": "night"
    },
    { "id": "r24", "price": [8.50, "2027-07-01", 9], "watch": {"text": ["x"]} }
  ],
  "air": [
    {"name": "Ciampino", "price": 1.50, "note": "“price”: 1.50"},
    {"name": "Fiumicino", "price":14 }
  ]
}
`;
test('only the number changes in the file: everything else stays as people have written it',()=>{
  const change=(key,price)=>{const after=written(FILE,key,price);let i=0;while(FILE[i]===after[i])i++;let j=0;while(j<FILE.length-i&&j<after.length-i&&FILE.at(-1-j)===after.at(-1-j))j++;return[FILE.slice(0,i).split('\n').length,FILE.slice(i,FILE.length-j),after.slice(i,after.length-j),JSON.parse(after)]};
  for(const[key,price,line,of]of[['tap.price',1.6,4,c=>c.tap.price],['tap.cap',9,4,c=>c.tap.cap],['bit',1.6,8,c=>c.items[0].price],['night',2,10,c=>c.items[1].price],['r24',9.2,14,c=>c.items[2].price],['r24',[8.5,'2027-07-01',9.2],14,c=>c.items[2].price],['air.Ciampino',1.6,17,c=>c.air[0].price],['air.Fiumicino',14.9,18,c=>c.air[1].price]]){
    const[at,,,c]=change(key,price);assert.equal(at,line,key);assert.deepEqual(of(c),price,key);
    const before=JSON.parse(FILE), put=(c,v)=>key.startsWith('tap.')?c.tap[key.slice(4)]=v:key.startsWith('air.')?c.air.find(x=>x.name===key.slice(4)).price=v:c.items.find(x=>x.id===key).price=v;
    put(before,price);assert.deepEqual(c,before,`${key}: nothing else`);
  }
  assert.equal(JSON.parse(written('{"items":[{"id":"bit","price":1,"url":"x","price":1.50}]}','bit',2)).items[0].price,2,'if somebody has written it twice by mistake the last one counts, like in the app');
  assert.match(written(FILE,'bit',1.6),/"bit", "price": 1\.60, /,'with two decimals, like the others');assert.match(written(FILE,'bit',2),/"bit", "price": 2, /);
  assert.match(written(FILE,'r24',[8.5,'2027-07-01',9.2]),/"price": \[8\.50, "2027-07-01", 9\.20\], "watch"/);
});
test('an increase that had been announced keeps its day',()=>{
  const p=[2,'2027-06-13',2.5];
  assert.equal(updated(1.5,1.6,'2027-01-05'),1.6);assert.deepEqual(updated(p,2.6,'2027-06-01'),[2,'2027-06-13',2.6],'the page already says what it will cost');
  assert.equal(updated(p,2.6,'2027-06-13'),2.6,'the day has come');assert.deepEqual(updated(p,2.2,'2027-02-01'),[2.2,'2027-06-13',2.5],'it’s still far: today’s price has changed');
  for(const n of[2.5,2.7])assert.equal(updated(p,n,'2027-02-01'),n,'the increase has come before its day');
  assert.equal(updated([2,'2027-06-13',1.5],1.5,'2027-02-01'),1.5,'or the discount');assert.deepEqual(updated([2,'2027-06-13',1.5],2.2,'2027-02-01'),[2.2,'2027-06-13',1.5]);
});

// ---------------------------------------------------------------- the whole program, with a repository on this computer in place of GitHub
const ROME=`{
  "name": "Rome",
  "country": "Italy",
  "alias": "",
  "checked": "2027-01-01",
  "where": "At ticket machines.",
  "items": [
    {
      "id": "bit",
      "kind": "ticket",
      "name": "BIT",
      "price": 1.50,
      "rides": 1,
      "note": "100 minutes.",
      "url": "https://a.it/bit"
    },
    {
      "id": "r24",
      "kind": "day",
      "name": "Roma 24h",
      "price": 8.50,
      "span": 1,
      "note": "24 hours.",
      "url": "https://a.it/24"
    }
  ]
}
`;
const missing=(was,now)=>({labels:['x'],since:'2027-01-03',was:String(was),sure:1,now}), STATE={checked:'2027-01-04',prices:{'rome/bit':missing(1.5,1.6),'rome/r24':missing(8.5,9)},rules:{},pages:{}};
const BIT='**Rome**, BIT: €1.50 → **€1.60** · [official page](https://a.it/bit)', R24='**Rome**, Roma 24h: €8.50 → **€9** · [official page](https://a.it/24)';
function github(t,body=question([BIT,R24]),state=STATE){
  const home=mkdtempSync(join(tmpdir(),'answer-'));t.after(()=>rmSync(home,{recursive:true}));
  const git=(where,...a)=>execFileSync('git',['-c','user.name=test','-c','user.email=test@example.com',...a],{cwd:join(home,where),encoding:'utf8',stdio:'pipe'});
  mkdirSync(join(home,'bin'));mkdirSync(join(home,'person/cities'),{recursive:true});git('','init','-q','--bare','-b','main','github');git('person','init','-q','-b','main');git('person','remote','add','origin','../github');
  const save=(files,message)=>{for(const f in files)writeFileSync(join(home,'person',f),files[f]);git('person','add','-A');git('person','commit','-qm',message)}, push=()=>git('person','push','-q','origin','main');
  save({'cities/rome.json':ROME,'rates.json':'{"date":"2027-01-04","values":{"GBP":0.8367}}','state.json':JSON.stringify(state)},'Daily check');push();git('','clone','-q','github','work');
  // a "gh" that keeps the notice in a file and writes down what it’s asked to do
  writeFileSync(join(home,'body.md'),body);writeFileSync(join(home,'gh.txt'),'');
  writeFileSync(join(home,'bin/gh'),`#!${process.execPath}\nconst fs=require('fs'),a=process.argv.slice(2);fs.appendFileSync('${home}/gh.txt',JSON.stringify(a)+'\\n');if(a[1]==='view')console.log(fs.readFileSync('${home}/body.md','utf8'));if(a[1]==='edit'||a[1]==='create')fs.writeFileSync('${home}/body.md',a.at(-1));if(a[1]==='list')console.log('[]');\n`);chmodSync(join(home,'bin/gh'),0o755);
  const run=(file,...a)=>{
    writeFileSync(join(home,'gh.txt'),'');
    const r=spawnSync(process.execPath,[join(import.meta.dirname,file),...a],{cwd:join(home,'work'),encoding:'utf8',env:{...process.env,PATH:join(home,'bin')+':'+process.env.PATH,GITHUB_EVENT_PATH:join(home,'event.json'),GITHUB_REPOSITORY:'who/prices',NOW:'2027-01-05T08:00:00Z'}});
    assert.equal(r.status,0,r.stdout+r.stderr);
    return readFileSync(join(home,'gh.txt'),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)).filter(a=>!['view','list'].includes(a[1]));
  };
  return{home,save,push,git,run,now:f=>{try{return git('github','show','main:'+f)}catch{return null}},notice:()=>readFileSync(join(home,'body.md'),'utf8'),commits:()=>git('github','log','--format=%s','main').trim().split('\n'),
    reply(words,{who='OWNER',title=ASK,by='github-actions[bot]'}={}){
      writeFileSync(join(home,'event.json'),JSON.stringify({issue:{number:7,title,user:{login:by}},comment:{body:words,author_association:who,user:{login:'who'}}}));
      return run('answer.mjs');
    }};
}
const last=calls=>calls.at(-1);
test('“yes” writes the new prices in the file of the city and puts them online',t=>{
  const g=github(t), calls=g.reply('Yes\n\nSent from my iPhone');
  assert.equal(g.now('cities/rome.json'),ROME.replace('1.50','1.60').replace('8.50','9'));assert.equal(g.now('state.json'),JSON.stringify(STATE),'the memory belongs to the daily check');assert.equal(g.now('rejected.json'),null);
  assert.equal(g.commits().length,2);assert.match(g.commits()[0],/Rome/);
  assert.deepEqual(calls.map(a=>a.slice(0,3)),[['workflow','run','publish.yml'],['issue','edit','7'],['issue','close','7']]);
  assert.deepEqual(rowsIn(g.notice()).map(r=>r.text.slice(0,10)),['✅ Accepted','✅ Accepted']);assert.match(last(calls)[4],/Accepted.*\n\n- \*\*Rome\*\*, BIT: €1\.60\n- \*\*Rome\*\*, Roma 24h: €9/);
});
test('“no” leaves the price as it is, and the same question isn’t asked again',t=>{
  const g=github(t), calls=g.reply('no 1, yes 2',{who:'COLLABORATOR'});
  assert.equal(g.now('cities/rome.json'),ROME.replace('8.50','9'));assert.deepEqual(JSON.parse(g.now('rejected.json')),{'rome/bit':'2027-01-05'});
  assert.match(last(calls)[4],/Accepted.*\n\n- \*\*Rome\*\*, Roma 24h: €9\n\n.*Rejected.*\n\n- \*\*Rome\*\*, BIT: €1\.50 · \[edit\]\(https:\/\/github\.com\/who\/prices\/edit\/main\/cities\/rome\.json\)/s);
  assert.deepEqual(offers({cities:[{id:'rome',...JSON.parse(g.now('cities/rome.json'))}]},{...STATE,rejected:JSON.parse(g.now('rejected.json'))}),[]);
});
const BROKEN=ROME.replace('"rides": 1,','"rides": 1');
test('if there’s a mistake in a file the reply says which one and changes nothing, and then it can be sent again',t=>{
  const g=github(t);g.save({'cities/paris.json':BROKEN},'Oops');g.push();
  const calls=g.reply('yes');assert.deepEqual(calls.map(a=>a[1]),['comment']);
  assert.match(calls[0][4],/Nothing has changed.* mistake .*\n\n- \*\*cities\/paris\.json\*\*, line 14: .* comma .* · \[edit\]\(https:\/\/github\.com\/who\/prices\/edit\/main\/cities\/paris\.json\)\n\n.* reply again/s);
  assert.equal(g.now('cities/rome.json'),ROME);assert.equal(rowsIn(g.notice()).filter(r=>!r.done).length,2);
  g.save({'cities/paris.json':ROME},'Corrected');g.push();assert.deepEqual(g.reply('yes').map(a=>a[1]),['run','edit','close']);
});
test('if what comes out isn’t right nothing is saved either',t=>{
  const odd={...STATE,prices:{'rome/bit':missing(1.5,-1.6)}}, g=github(t,question(offers({cities:[{id:'rome',...JSON.parse(ROME)}]},odd).map(x=>x.row)),odd), calls=g.reply('yes');
  assert.deepEqual(calls.map(a=>a[1]),['comment']);assert.match(calls[0][4],/Nothing has changed.*rome\.json.*“BIT”/s);assert.equal(g.commits().length,1);
});
test('a mistake in a file doesn’t stop the questions: they are about the prices that are online',t=>{
  const g=github(t,'');g.save({'data.json':JSON.stringify({cities:[{id:'rome',...JSON.parse(ROME)}]}),'cities/rome.json':BROKEN},'Oops');g.push();g.git('work','pull','-q');
  assert.deepEqual(g.run('ask.mjs').map(a=>rowsIn(a[5]).map(r=>r.text)),[[BIT,R24]]);
});
test('the prices rejected before are remembered too',t=>{
  const g=github(t);g.reply('no 2');g.reply('no');
  assert.deepEqual(Object.keys(JSON.parse(g.now('rejected.json'))).sort(),['rome/bit','rome/r24']);assert.equal(g.now('cities/rome.json'),ROME);
});
test('the prices without an answer keep waiting, and a second reply can deal with them',t=>{
  const g=github(t), calls=g.reply('yes 2');
  assert.deepEqual(calls.map(a=>a[1]),['run','edit','comment'],'it stays open');assert.match(last(calls)[4],/Still waiting for an answer: 1\./);assert.deepEqual(rowsIn(g.notice()).map(r=>r.done),[false,true]);
  assert.deepEqual(g.reply('yes').map(a=>a[1]),['run','edit','close']);assert.equal(g.now('cities/rome.json'),ROME.replace('1.50','1.60').replace('8.50','9'));
  const late=g.reply('no');assert.deepEqual(late.map(a=>a[1]),['comment']);assert.match(last(late)[4],/nothing left to decide/i);assert.equal(g.commits().length,3);
});
test('nobody else can change the prices, and other notices aren’t questions',t=>{
  const g=github(t);
  for(const who of['NONE','CONTRIBUTOR','FIRST_TIMER','FIRST_TIME_CONTRIBUTOR','MANNEQUIN',undefined])assert.deepEqual(g.reply('yes',{who:who??'—'}),[],who);
  assert.deepEqual(g.reply('yes',{title:'Prices to check'}),[]);assert.deepEqual(g.reply('yes',{by:'stranger'}),[],'a page written by somebody else with the same title');
  assert.equal(g.commits().length,1);assert.deepEqual(rowsIn(g.notice()).map(r=>r.done),[false,false]);
});
test('GitHub starts the program for the replies to these notices, and not for strangers',()=>{
  const yml=readFileSync(join(import.meta.dirname,'.github/workflows/answer.yml'),'utf8'), [,when]=yml.match(/\n    if: (.*)\n/), [,words]=when.match(/contains\(github\.event\.issue\.title, '(.+?)'\)/);
  for(const title of[ASK,TEST])assert.ok(title.includes(words),title);
  assert.match(when,/^github\.event\.issue\.user\.login == 'github-actions\[bot\]' && /);assert.match(when,/ && contains\(fromJSON\('\["OWNER", "COLLABORATOR"\]'\), github\.event\.comment\.author_association\)$/);assert.doesNotMatch(when,/\|\|/);
  assert.doesNotMatch(yml.replace(/\n    if: .*\n/,''),/github\.event\.(comment|issue\.(title|body))/,'what others write never ends up in a command');
});
test('if the reply isn’t clear it says so and changes nothing',t=>{
  const g=github(t), calls=g.reply('Yes, but the second one is $(touch hacked) wrong');
  assert.deepEqual(calls.map(a=>a.slice(0,4)),[['issue','comment','7','--body']]);assert.match(calls[0][4],/didn’t understand.*nothing has changed.*`yes 1, no 2`.*waiting for an answer: 1, 2\./is);assert.doesNotMatch(calls[0][4],/hacked/,'it never repeats what others write');
  assert.equal(g.commits().length,1);assert.equal(existsSync(join(g.home,'work/hacked')),false);
});
test('a price corrected in the meantime isn’t touched',t=>{
  const g=github(t);g.save({'cities/rome.json':ROME.replace('1.50','1.70')},'BIT');g.push();const calls=g.reply('yes');
  assert.equal(g.now('cities/rome.json'),ROME.replace('1.50','1.70').replace('8.50','9'));assert.deepEqual(rowsIn(g.notice()).map(r=>r.text.split(':')[0]),['➖ No longer needed','✅ Accepted']);assert.match(last(calls)[4],/No longer needed/);
  const again=github(t);again.save({'state.json':JSON.stringify({...STATE,prices:{'rome/bit':missing(1.5,1.8),'rome/r24':missing(8.5,9)}})},'Daily check');again.push();again.reply('yes');
  assert.equal(again.now('cities/rome.json'),ROME.replace('8.50','9'),'the page has changed again: what the email says is no longer true');
});
test('if somebody saves something else at the same moment it starts again from there',t=>{
  const g=github(t);g.save({'cities/rome.json':ROME.replace('24 hours.','A whole day.')},'Roma 24h');
  writeFileSync(join(g.home,'work/.git/hooks/pre-push'),`#!/bin/sh\n[ -e '${g.home}/pushed' ] && exit 0\ntouch '${g.home}/pushed'\ncd '${g.home}/person' && env -u GIT_DIR git push -q origin main\n`);chmodSync(join(g.home,'work/.git/hooks/pre-push'),0o755);
  assert.equal(last(g.reply('yes'))[1],'close');assert.ok(existsSync(join(g.home,'pushed')));
  assert.equal(g.now('cities/rome.json'),ROME.replace('24 hours.','A whole day.').replace('1.50','1.60').replace('8.50','9'));assert.equal(g.commits().length,3);
});
test('the test email can be answered like the real ones, but it changes nothing',t=>{
  const g=github(t), calls=g.reply('Sì 1, no 2',{title:TEST});
  assert.deepEqual(calls.map(a=>a[1]),['edit','close']);assert.match(last(calls)[4],/test.*nothing has changed.*Accepted.*€1\.50 → \*\*€1\.60\*\*.*Rejected.*Roma 24h/is);assert.doesNotMatch(last(calls)[4],/ten minutes|edit/);
  assert.equal(g.commits().length,1);assert.deepEqual(g.reply('what?',{title:TEST}).map(a=>a[1]),['comment']);
});
test('the whole way: the memory of the daily check, the email and the reply',t=>{
  const g=github(t,''), [created,...more]=g.run('ask.mjs');
  assert.deepEqual(more,[]);assert.deepEqual(created.slice(0,4),['issue','create','--title',ASK]);assert.deepEqual(rowsIn(created[5]).map(r=>r.text),[BIT,R24]);
  assert.deepEqual(g.reply('yes').map(a=>a[1]),['run','edit','close']);assert.equal(g.now('cities/rome.json'),ROME.replace('1.50','1.60').replace('8.50','9'));
  assert.deepEqual(g.run('ask.mjs'),[],'nothing left to ask');
});
test('the test email looks like the real ones, and says that it’s a test',t=>{
  const g=github(t,''), [created,...more]=g.run('ask.mjs','test');
  assert.deepEqual(more,[]);assert.equal(created[3],TEST);assert.match(created[5],/^\*\*This is only a test/);assert.match(created[5],/For @who$/);assert.equal(rowsIn(created[5]).length,2);
  assert.deepEqual(g.reply('yes 1, no 2',{title:TEST}).map(a=>a[1]),['edit','close']);assert.equal(g.commits().length,1);
});
