import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {anchor,howMuch,list} from './publish.mjs';
import {validate} from './validate.mjs';

const RATES='{"date":"2026-12-23","values":{"GBP":0.8367}}';
const city=(name,other={})=>({name,country:'Italy',alias:'',checked:'2026-12-23',where:'At ticket machines.',items:[
  {id:'bit',kind:'ticket',name:'BIT',price:1.5,rides:1,note:'100 minutes.',url:'https://www.atac.roma.it/bit'},
  {id:'r24',kind:'day',name:'Roma 24h',price:[8.5,'2027-07-01',9],span:1,note:'24 hours.',url:'https://www.atac.roma.it/24'}],...other});
// A small database with its history, like the one on GitHub: every edit is saved with a description, then the robot publishes.
function base(t){
  const home=mkdtempSync(join(tmpdir(),'prices-'));t.after(()=>rmSync(home,{recursive:true}));
  const git=(...a)=>execFileSync('git',['-c','user.name=test','-c','user.email=test@example.com',...a],{cwd:home,encoding:'utf8',stdio:'pipe'});
  const read=f=>existsSync(join(home,f))?readFileSync(join(home,f),'utf8'):null;
  git('init','-q','-b','main');mkdirSync(join(home,'cities'));
  const b={read,
    write:(description,files)=>{for(const f in files)writeFileSync(join(home,f),typeof files[f]==='string'?files[f]:JSON.stringify(files[f],null,2));git('add','-A');git('commit','-qm',description)},
    publish:(NOW='2026-12-25T22:30:00.000Z')=>{
      const r=spawnSync(process.execPath,[join(import.meta.dirname,'publish.mjs')],{cwd:home,encoding:'utf8',env:{PATH:process.env.PATH,NOW,GITHUB_STEP_SUMMARY:join(home,'.git/summary.md'),GITHUB_REPOSITORY:'who/prices'}});
      git('add','-A');if(git('status','--porcelain'))git('commit','-qm','Prices published');
      return{status:r.status,said:r.stdout+r.stderr,data:JSON.parse(read('data.json')),summary:read('.git/summary.md')}}};
  b.write('First prices',{'rates.json':RATES,'cities/rome.json':city('Rome')});
  return b;
}
const bit=(price,other)=>{const c=city('Rome',other);c.items[0].price=price;return{'cities/rome.json':c}};
const now=r=>r.data.cities.find(c=>c.id==='rome').items[0].price;

test('if everything is fine it writes the file for the app and the list',t=>{
  const b=base(t), r=b.publish();
  assert.equal(r.status,0,r.said);assert.equal(now(r),1.5);assert.equal(r.data.updated,'2026-12-25T22:30:00.000Z');
  assert.match(b.read('PRICES.md'),/Rome/);assert.match(r.said,/1 city.*2 prices/);
});
test('with an error it changes nothing, explains it and points at the line',t=>{
  const b=base(t);b.publish();const before=b.read('PRICES.md');
  b.write('Rome',{'cities/rome.json':JSON.stringify(city('Rome'),null,2).replace('"price": 1.5','"price": 1,80')});const r=b.publish();
  assert.equal(r.status,1);assert.equal(now(r),1.5);assert.equal(b.read('PRICES.md'),before);
  assert.match(r.said,/^::error file=cities\/rome\.json,line=12::.*use the dot: 1\.80/m);
  assert.match(r.summary,/cities\/rome\.json.*line 12.*use the dot: 1\.80/);assert.match(r.summary,/the prices it had before/);
});
test('if nothing has changed the date stays the same, so phones have nothing to download',t=>{
  const b=base(t), date=b.publish().data.updated;
  assert.equal(b.publish('2026-12-31T08:00:00.000Z').data.updated,date);
  b.write('Where to buy',bit(1.5,{where:'In the app.'}));assert.equal(b.publish('2026-12-31T09:00:00.000Z').data.updated,'2026-12-31T09:00:00.000Z');
});
test('a price that doubles only passes if the description says confirmed',t=>{
  const b=base(t);b.publish();
  b.write('New price',bit(15));assert.equal(b.publish().status,1);
  b.write('Something else',{'cities/milan.json':city('Milan')});assert.equal(b.publish().status,1,'it stays blocked after another edit');
  b.write('New price\n\nConfirmed',bit(15,{checked:'2026-12-24'}));const r=b.publish();assert.equal(r.status,0,r.said);assert.equal(now(r),15);
  b.write('Typing mistake',bit(150));assert.equal(b.publish().status,1,'the word counted only for that time');
});
test('confirmed only counts for the city it’s written for',t=>{
  const b=base(t);b.write('Milan',{'cities/milan.json':city('Milan')});b.publish();
  const wrong=city('Milan');wrong.items[0].price=22;b.write('Milan',{'cities/milan.json':wrong});
  b.write('Rome: confirmed',bit(15));const r=b.publish();
  assert.equal(r.status,1);assert.match(r.said,/Milan/);assert.doesNotMatch(r.said,/Rome/);
});

test('amounts are written the English way, with their currency and planned increases',()=>{
  const all=[[{price:1.5},undefined,'€1.50'],[{price:12},undefined,'€12'],[{price:0},undefined,'free'],[{price:3.1},'GBP','£3.10'],[{price:46},'NOK','NOK 46'],[{price:4.6},'CHF','CHF 4.60'],[{price:12000},'ISK','ISK 12,000'],
    [{price:5.5,about:1},undefined,'about €5.50'],[{price:[8.5,'2027-07-01',9]},undefined,'€8.50, from 1 July 2027 €9'],[{price:[12000,'2027-01-04',12400]},'ISK','ISK 12,000, from 4 January 2027 ISK 12,400']];
  for(const[x,cur,want]of all)assert.equal(howMuch(x,cur),want);
});
const published=(cities,other)=>validate({cities:Object.fromEntries(Object.entries(cities).map(([f,c])=>[f+'.json',JSON.stringify(c)])),rates:RATES,updated:'2026-12-25T22:30:00.000Z',...other}).data;
test('the list: every city with its date, the link to edit it, and each price with its page',()=>{
  const data=published({rome:city('Rome',{tap:{price:1.5,about:1,cap:8.5,note:'Tap.',url:'https://www.atac.roma.it/tap(1)'}}),london:city('London',{cur:'GBP',doubt:'It usually changes in March.'}),'san-marino':city('San Marino')});
  const t=list(data,'who/prices');
  assert.ok(t.indexOf('## London')<t.indexOf('## Rome')&&t.indexOf('## Rome')<t.indexOf('## San Marino'),t);
  assert.match(t,/\[London\]\(#london\) · \[Rome\]\(#rome\) · \[San Marino\]\(#san-marino\)/,'an index, because on a phone it’s a long page');
  assert.match(t,/## Rome\n\nLast checked: 23 December 2026 · \[edit\]\(https:\/\/github\.com\/who\/prices\/edit\/main\/cities\/rome\.json\)/);
  assert.match(t,/\| \*\*BIT\*\*<br>100 minutes\. \| \[€1\.50\]\(https:\/\/www\.atac\.roma\.it\/bit\) \|/,'the price is the link to its page: on a phone there’s no room for another column');
  assert.match(t,/\| \*\*Contactless card\*\*<br>Tap\. \| \[about €1\.50\]\(https:\/\/www\.atac\.roma\.it\/tap%281%29\) \|/);
  assert.match(t,/\| \*\*Contactless card, daily cap\*\* \| \[€8\.50\]\(https:\/\/www\.atac\.roma\.it\/tap%281%29\) \|/);
  assert.match(t,/\n\n\*\*Worth checking:\*\* It usually changes in March\.\n/,'the same words as in the app');
});
test('where public transport is free, the list says so and has the page to check',()=>{
  const free={until:'2027-04-15',note:'Buses are free until 15 April 2027.',url:'https://www.example.com/free(1)'};
  const t=list(published({rome:city('Rome',{free}),milan:city('Milan')}),'who/prices'), [milan,rome]=t.split(/^## /m).slice(1);
  assert.match(rome,/Last checked: .*\n\nFree: Buses are free until 15 April 2027\. \[open\]\(https:\/\/www\.example\.com\/free%281%29\)\n\n/);
  assert.doesNotMatch(milan,/Free:/);
});
test('the list says which prices the daily check follows, and why it can’t follow the others',()=>{
  const data=published({rome:city('Rome')}), rows=prices=>list(data,'who/prices',{prices,pages:{}});
  const t=rows({'rome/bit':{labels:['BIT €']},'rome/r24':{why:'refused'}});
  assert.match(t,/\| \*\*BIT\*\*.*\| ✓ price<br>\*\*By hand:\*\* 100 minutes \|/);assert.match(t,/\| \*\*Roma 24h\*\*.*\| \*\*By hand:\*\* price \(the website turns programs away\), 24 hours \|/);assert.match(t,/1 price out of 2/);
  for(const[why,says]of[['absent',/that amount isn’t on the page/],['about',/approximate/],['forbidden',/asks programs not to read/],['unreachable',/doesn’t open/],['gone',/no longer exists/]])assert.match(rows({'rome/r24':{why}}),says);
  assert.match(rows({'rome/bit':{labels:[],since:'2027-01-02'}}),/\| \*\*BIT\*\*.*\| \*\*To check:\*\* price \(missing since 2 January 2027\)<br>\*\*By hand:\*\* 100 minutes \|/);
  assert.match(rows({}),/\| \*\*BIT\*\*.*\| \*\*By hand:\*\* price \(the check hasn’t looked for it yet\), 100 minutes \|/);
  assert.match(list(data,'who/prices'),/0 prices out of 2/);
});
test('if the check reads another page, the list has that link too',()=>{
  const c=city('Rome');c.items[0].watch='https://www.trenitalia.com/lazio';c.items[1].watch={url:'https://www.trenitalia.com/lazio',text:['8.50']};
  const t=list(published({rome:c}),'who/prices',{prices:{'rome/bit':{labels:['x']},'rome/r24':{why:'absent'}},pages:{}});
  assert.match(t,/\| \*\*BIT\*\*.*\| ✓ price \(\[here\]\(https:\/\/www\.trenitalia\.com\/lazio\)\)<br>/);
  assert.match(t,/\| \*\*Roma 24h\*\*.*\| \*\*By hand:\*\* price \(the words “8\.50” aren’t on \[this page\]\(https:\/\/www\.trenitalia\.com\/lazio\)\), 24 hours \|/);
});
test('where the check looks for some words instead of the price, the list says which ones',()=>{
  const c=city('Rome');c.items[0].watch={text:['Base rate € 1,21','a|b']};c.items[1].watch={url:'https://www.trenitalia.com/single',text:['Adult €1.50']};
  const rows=c=>list(published({rome:c}),'who/prices',{prices:{'rome/bit':{labels:[]},'rome/r24':{labels:[]}},pages:{}}), t=rows(c);
  assert.match(t,/\| \*\*BIT\*\*.*\| ✓ price \(the page still says “Base rate € 1,21”, “a\\\|b”\)<br>/);
  assert.match(t,/\| \*\*Roma 24h\*\*.*\| ✓ price \(\[this page\]\(https:\/\/www\.trenitalia\.com\/single\) still says “Adult €1\.50”\)<br>/);
  assert.match(t,/2 prices out of 2/);
  c.items[0].watch.text=['Adult €4 | Adult €3'];
  assert.match(rows(c),/\| \*\*BIT\*\*.*\| ✓ price \(the page still says “Adult €4” or “Adult €3”\)<br>/);
  c.items[0].watch.remind=c.items[1].watch.remind=1;
  assert.match(rows(c),/\| \*\*Roma 24h\*\*.*\| \*\*In part:\*\* price \(\[this page\]\(https:\/\/www\.trenitalia\.com\/single\) still says “Adult €1\.50”, but it may be out of date\)<br>/);
});
test('a price watched on a page that may stay old isn’t counted among the sure ones',()=>{
  const c=city('Rome');c.items[0].watch={url:'https://www.trenitalia.com/news',remind:1};c.items[1].watch={remind:1};
  const rows=(a,b)=>list(published({rome:c}),'who/prices',{prices:{'rome/bit':a,'rome/r24':b},pages:{}}), t=rows({labels:['x']},{labels:['x']});
  assert.match(t,/0 prices out of 2/);assert.match(t,/in part you get a reminder every three months/);
  assert.match(t,/\| \*\*BIT\*\*.*\| \*\*In part:\*\* price \(it’s on \[this page\]\(https:\/\/www\.trenitalia\.com\/news\), which may be out of date\)<br>/);
  assert.match(t,/\| \*\*Roma 24h\*\*.*\| \*\*In part:\*\* price \(it’s on the page, which may be out of date\)<br>/);
  assert.match(rows({labels:['x'],since:'2027-01-02'},{why:'absent'}),/\| \*\*BIT\*\*.*\| \*\*To check:\*\* price \(missing since 2 January 2027\).*\|\n\| \*\*Roma 24h\*\*.*\| \*\*By hand:\*\* price \(that amount isn’t on the page\), 24 hours \|/);
});
test('the list says at the top what a person has to check, and explains every word it uses next to the tickets',()=>{
  const top=list(published({rome:city('Rome')}),'who/prices').split('\n## ')[0];
  assert.match(top,/The first time.*compare everything/);assert.match(top,/By hand:.*4 things in 1 city/);assert.match(top,/once a year/);
  for(const word of['By hand:','In part:','To check:','Worth checking:'])assert.match(top,new RegExp(`\n- \\*\\*${word}\\*\\* `),word);
});
test('at the top of the list there’s the day of the last automatic check',()=>{
  const data=published({rome:city('Rome')}), top=state=>list(data,'who/prices',state).split('\n\n').slice(0,2).join('\n');
  assert.match(top({checked:'2026-12-27',prices:{}}),/^# Prices and rules\n\*\*Last automatic check: 27 December 2026\.\*\*.*\[Check prices\]\(https:\/\/github\.com\/who\/prices\/actions\/workflows\/watch\.yml\)/);
  assert.match(top(),/The automatic check hasn’t run yet/);
});
test('the list has the rules too: everything the app says about a city, next to the page where it can be checked',()=>{
  const t=list(published({rome:city('Rome',{ride:'One ride: up to 100 minutes, transfers included.',tap:{price:1.5,cap:8.5,note:'Tap every time you change too.',url:'https://a.it/tap'},air:[{name:'Ciampino',price:2.7,note:'Bus 520 | bus 720.',url:'https://a.it/air',go:'Stops'}],
    more:['Already use Urbi?','https://a.it/urbi(1)','See how'],tip:['Your hotel gives you a free ticket.','https://a.it/tip','Read more']}),milan:city('Milan',{more:['The 48-hour ticket is gone.']})}),'who/prices'), [milan,rome]=t.split(/^## /m).slice(1);
  assert.match(rome,/\n\nOne ride: up to 100 minutes, transfers included\.<br>\*\*By hand:\*\* 100 minutes, transfers\n\nWhere to buy: At ticket machines\.\n\n\| Ticket and rule \| Price \| Checked every day \|\n/);
  assert.match(rome,/\| \*\*Contactless card\*\*<br>Tap every time you change too\. \| \[€1\.50\]/);assert.match(rome,/\| \*\*Ciampino\*\*<br>Bus 520 \\\| bus 720\. \| \[€2\.70\]/);
  assert.match(rome,/\n\nAlso in the app: Already use Urbi\? \[See how\]\(https:\/\/a\.it\/urbi%281%29\)\n/);assert.match(rome,/\n\nAlso in the app: Your hotel gives you a free ticket\. \[Read more\]/);
  assert.match(milan,/\n\nAlso in the app: The 48-hour ticket is gone\.\n/);assert.doesNotMatch(milan,/undefined|One ride/);
});
test('the list says which parts of the rules the daily check follows, and which are left to a person',()=>{
  const c=city('Rome');c.items[0].note='100 minutes, transfers included. On board it costs €3.';
  const rows=rules=>list(published({rome:c}),'who/prices',{checked:'2027-01-02',prices:{'rome/bit':{labels:[]},'rome/r24':{why:'refused'}},rules,pages:{}}), url=c.items[0].url;
  assert.match(rows({'rome/bit/100 minutes':{url,labels:[]},'rome/bit/€3':{url,labels:[]},'rome/bit/transfers':{url,labels:['x']}}),/\| \*\*BIT\*\*.*\| ✓ price, 100 minutes, €3, transfers \|/);
  assert.match(rows({'rome/r24/24 hours':{url,labels:[]}}),/\| \*\*Roma 24h\*\*.*\| ✓ 24 hours<br>\*\*By hand:\*\* price \(the website turns programs away\) \|/);
  assert.match(rows({'rome/bit/100 minutes':{url,labels:[]},'rome/bit/€3':{url,labels:[],since:'2027-01-02'}}),/\| \*\*BIT\*\*.*\| \*\*To check:\*\* €3 \(missing since 2 January 2027\)<br>✓ price, 100 minutes<br>\*\*By hand:\*\* transfers \|/);
  const t=rows({'rome/bit/100 minutes':{url,labels:[]}});assert.match(t,/1 price out of 2/);assert.match(t,/1 part of the rules out of 4/);assert.match(t,/4 things in 1 city/,'€3, transfers, the price of Roma 24h and its 24 hours');
  c.items[0].note='Airport not included. For one person only.';assert.match(rows({}),/\| \*\*BIT\*\*.*\| ✓ price<br>\*\*By hand:\*\* airport, who can use it \|/);
});
test('what counts as one ride has its own line, with who checks it',()=>{
  const rome=(text,rules)=>list(published({rome:city('Rome',{ride:text})}),'who/prices',{prices:{'rome/bit':{labels:[]}},rules,pages:{}}).split('## Rome')[1];
  assert.match(rome('One ride: up to 100 minutes, transfers included.',{'rome/one.ride/100 minutes':{url:'https://www.atac.roma.it/bit',labels:[]}}),/\n\nOne ride: up to 100 minutes, transfers included\.<br>✓ 100 minutes<br>\*\*By hand:\*\* transfers\n\n/);
  assert.match(rome('One ride: a bus trip.'),/\n\nOne ride: a bus trip\.\n\n/,'nothing in it to look for');
});
test('a rule found on a page that may stay old is followed only in part: the sure pages are the ones where a price is followed',()=>{
  const c=city('Rome',{ride:'One ride: up to 100 minutes.'}), found=url=>({url,labels:[]}), news='https://www.trenitalia.com/news';
  const rows=(r24,rules)=>list(published({rome:c}),'who/prices',{prices:{'rome/bit':{labels:['x']},'rome/r24':r24},rules,pages:{}});
  c.items[0].watch={link:'Price list'};c.items[1].watch={url:news,remind:1};
  const t=rows({labels:['x']},{'rome/bit/100 minutes':found('https://www.atac.roma.it/bit → Price list'),'rome/one.ride/100 minutes':found(news),'rome/r24/24 hours':found(news)});
  assert.match(t,/\| \*\*BIT\*\*.*\| ✓ price, 100 minutes \|/);
  assert.match(t,/\| \*\*Roma 24h\*\*.*\| \*\*In part:\*\* price \(it’s on \[this page\]\(https:\/\/www\.trenitalia\.com\/news\), which may be out of date\), 24 hours \|/);
  assert.match(t,/\n\nOne ride: up to 100 minutes\.<br>\*\*In part:\*\* 100 minutes\n\n/);assert.match(t,/1 part of the rules out of 3/);
  assert.match(rows({why:'refused'},{'rome/r24/24 hours':found(c.items[1].url)}),/\| \*\*Roma 24h\*\*.*\| \*\*In part:\*\* 24 hours<br>\*\*By hand:\*\* price \(the website turns programs away\) \|/,'it can be an announcement, which stays as it is for ever');
});
test('the memory of the daily check ends up in the published list',t=>{
  const b=base(t);b.write('Price check',{'state.json':{prices:{'rome/bit':{labels:['BIT €']}},pages:{}}});
  assert.equal(b.publish().status,0);assert.match(b.read('PRICES.md'),/\| \*\*BIT\*\*.*\| ✓ price<br>/);
});
test('links to a city inside the page work with spaces and accents',()=>{
  assert.deepEqual(['Rome','San Marino','Andorra la Vella','Chișinău','Reykjavík'].map(anchor),['rome','san-marino','andorra-la-vella','chi%C8%99in%C4%83u','reykjav%C3%ADk']);
});
