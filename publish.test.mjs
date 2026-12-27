import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {anchor,howMuch,list} from './publish.mjs';
import {prices,validate} from './validate.mjs';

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
// The list. "rows" reads the table of Rome: name and rule, price, what's left to check. "checks" is the last column for one ticket.
const BIT='https://www.atac.roma.it/bit', DAY='https://www.atac.roma.it/24', NEWS='https://www.trenitalia.com/news', DONE='✓ Nothing to check';
const write=(c,state)=>list(published({rome:c}),'who/prices',state), rows=t=>t.split('\n## Rome\n')[1].split('\n## ')[0].split('\n').filter(l=>l.startsWith('| **')).map(l=>l.slice(2,-2).split(' | '));
const checks=(t,name)=>rows(t).find(([x])=>x.startsWith(`**${name}**`))[2].split('<br>');
test('the list: every city with its date, the link to edit it, and a table with each ticket, its rule, its price and its page',()=>{
  const data=published({rome:city('Rome',{tap:{price:1.5,about:1,cap:8.5,note:'Tap.',url:'https://www.atac.roma.it/tap(1)'}}),london:city('London',{cur:'GBP'}),'san-marino':city('San Marino')});
  const t=list(data,'who/prices');
  assert.ok(t.indexOf('## London')<t.indexOf('## Rome')&&t.indexOf('## Rome')<t.indexOf('## San Marino'),t);
  assert.match(t,/\n- \[London\]\(#london\): .*\n- \[Rome\]\(#rome\): .*\n- \[San Marino\]\(#san-marino\): .*\n/,'the list at the top leads to each city, because on a phone it’s a long page');
  assert.match(t,/## Rome\n\nLast checked: 23 December 2026 · \[edit\]\(https:\/\/github\.com\/who\/prices\/edit\/main\/cities\/rome\.json\)/);
  assert.match(t,/\n\n\| Ticket and rule \| Price \| What you need to check, and why \|\n\|:--\|:--\|:--\|\n\| \*\*Contactless card\*\*/);
  assert.deepEqual(rows(t).map(r=>r.slice(0,2)),[['**Contactless card**<br>Tap.','[about €1.50](https://www.atac.roma.it/tap%281%29)'],['**Contactless card, daily cap**','[€8.50](https://www.atac.roma.it/tap%281%29)'],
    ['**BIT**<br>100 minutes.',`[€1.50](${BIT})`],['**Roma 24h**<br>24 hours.',`[€8.50, from 1 July 2027 €9](${DAY})`]],'the price is the link to its page');
});
test('the last column says what a person has to check and why, or that there’s nothing to check',()=>{
  const t=write(city('Rome'),{prices:{'rome/bit':{labels:['BIT €']},'rome/r24':{why:'refused'}},rules:{'rome/bit/100 minutes':{url:BIT,labels:[]},'rome/r24/24 hours':{why:'absent'}},pages:{[DAY]:{why:'refused'}}});
  assert.deepEqual(rows(t).map(r=>r[2]),[DONE,'**Check the price and that it lasts 24 hours.** The official page doesn’t let programs in.']);
  const all=write(city('Rome'),{prices:{'rome/bit':{labels:[]},'rome/r24':{labels:[]}},rules:{'rome/bit/100 minutes':{url:BIT,labels:[]},'rome/r24/24 hours':{url:DAY,labels:[]}},pages:{}});
  assert.deepEqual(rows(all).map(r=>r[2]),[DONE,DONE]);
});
test('the list at the top says in which cities there’s something to check, how many things and of which kind',()=>{
  const all={doubt:'It usually changes in March.',free:{note:'Buses are free.',url:'https://a.it/free'},air:[{name:'Ciampino',price:2.7,note:'€2 on board.',url:'https://a.it/air',go:'Stops'}]}, rome=city('Rome',all), milan=city('Milan'), oslo=city('Oslo');
  rome.items[0].note='100 minutes, transfers included. Not valid to the airport. For one person only.';
  const followed=id=>({[id+'/bit']:{labels:[]},[id+'/r24']:{labels:[]}}), rules=id=>({[id+'/bit/100 minutes']:{url:BIT,labels:[]},[id+'/r24/24 hours']:{url:DAY,labels:[]}});
  const top=(cities,state)=>list(published(cities),'who/prices',state).split('\n## ')[0].split('once a year.\n\n')[1].trim().replaceAll('\u00a0',' ').split('\n\nIn brackets:')[0].split('\n');
  const state={prices:{...followed('milan'),...followed('oslo')},rules:{...rules('milan'),...rules('oslo')},pages:{}}, ROME='3 prices, 2 durations, 1 transfer rule, 1 airport rule, 1 rule on who can use it, 1 other amount, 1 rule on free travel, 1 doubt';
  assert.deepEqual(top({rome,milan,oslo},state),[`**To check: 11 things in 1 city** (${ROME})`,'',`- [Rome](#rome): **11** (${ROME})`,'','Nothing to check in [Milan](#milan) and [Oslo](#oslo).']);
  delete state.prices['milan/r24'];delete state.rules['oslo/bit/100 minutes'];
  assert.deepEqual(top({milan,oslo},state),['**To check: 3 things in 2 cities** (1 price, 2 durations)','','- [Milan](#milan): **2** (1 price, 1 duration)','- [Oslo](#oslo): **1** (1 duration)']);
  assert.deepEqual(top({milan},{prices:followed('milan'),rules:rules('milan'),pages:{}}),['Nothing to check in [Milan](#milan).']);
  assert.match(write(city('Rome')),/\(2\u00a0prices, 2\u00a0durations\)/,'on a phone the number stays on the same line as its word');
});
test('the reason why a person has to check a price',()=>{
  const why=(memory,watch,page)=>{const c=city('Rome');c.items[0].watch=watch;return checks(write(c,{prices:{'rome/bit':memory,'rome/r24':{labels:[]}},rules:{'rome/bit/100 minutes':{url:DAY,labels:[]}},pages:page?{[BIT]:{why:page}}:{}}),'BIT').join('<br>')};
  const other=`[another page](${NEWS})`;
  for(const[want,...x]of[
    ['The official page doesn’t let programs in.',{why:'refused'}],['The official page asks programs not to read it.',{why:'forbidden'}],['The official page doesn’t open for the program.',{why:'unreachable'}],['The official page no longer exists.',{why:'gone'}],
    ['The program can’t find this price on the official page.',{why:'absent'}],['It’s approximate, so there’s no exact price to look for.',{why:'about'}],
    ['The program looks for “Single 1,50” on the official page and can’t find it.',{why:'absent'},{text:['Single 1,50']}],[`The program can’t find this price on ${other}.`,{why:'absent'},NEWS],
    [`The program looks for it on ${other}, which doesn’t let programs in.`,{why:'refused'},NEWS],[`The program looks for “Adult €4” or “Adult €3”, “per km” on ${other} and can’t find it.`,{why:'absent'},{url:NEWS,text:['Adult €4 | Adult €3','per km']}],
    ['The official page may be out of date, so the program can’t be sure.',{labels:[]},{remind:1}],[`The program only finds this on ${other}, which may be out of date.`,{labels:[]},{url:NEWS,remind:1}],
    [`The official page doesn’t open for the program. The program only finds this on ${other}, which may be out of date.`,{labels:[]},{url:NEWS,remind:1},'unreachable'],
    [`The program only checks that ${other} still says “Single 1,50”, and that page may be out of date.`,{labels:[]},{url:NEWS,remind:1,text:['Single 1,50']}],
    ['The program only checks that the official page still says “Single 1,50”, and that page may be out of date.',{labels:[]},{remind:1,text:['Single 1,50']}],
  ])assert.equal(why(...x),`**Check the price.** ${want}`);
  assert.deepEqual(checks(write(city('Rome')),'BIT'),['**Check the price and the 100 minutes.** The program hasn’t looked for this yet.']);
  const free=city('Rome');free.items[0].price=0;assert.equal(checks(write(free,{prices:{'rome/bit':{why:'about'}}}),'BIT')[0],'**Check the price.** It’s free, so there’s no exact price to look for.');
  const news=city('Rome');Object.assign(news.items[0],{unofficial:1,url:NEWS});assert.equal(checks(write(news,{prices:{'rome/bit':{why:'refused'}}}),'BIT')[0],'**Check the price.** The page doesn’t let programs in.','the operator has nothing to do with this page');
  assert.equal(why({labels:[]},NEWS),DONE,'followed on another page that is kept up to date: nothing to do');assert.equal(why({labels:[]},{text:['Single 1,50']}),DONE);
});
test('the reason why a person has to check a part of a rule',()=>{
  const why=(name,note,rules={},page,watch)=>{const c=city('Rome');Object.assign(c.items[0],{name,note,watch});c.items[1].watch={url:NEWS,remind:1};
    return checks(write(c,{prices:{'rome/bit':{labels:[]},'rome/r24':{labels:[]}},rules:Object.fromEntries([...prices(c)[0].points.map(p=>['rome/'+p.key,{why:'absent'}]),...Object.entries(rules).map(([k,v])=>['rome/bit/'+k,{labels:[],...v}])]),pages:page?{[BIT]:{why:page}}:{}}),name)};
  assert.deepEqual(why('24-hour pass','From the driver it costs €3.'),['**Check that it lasts 24 hours.** The program can’t find “24 hours” on the official page: it may be written in another way.','**Check the €3.** The program can’t find “€3” on the official page.']);
  assert.deepEqual(why('BIT','75 minutes, transfers included.'),['**Check the 75 minutes.** The program can’t find “75 minutes” on the official page: it may be written in another way.','**Check if transfers are included.** The program can’t find anything about transfers next to the price on the official page.']);
  assert.deepEqual(why('BIT','75 minutes, transfers included.',{},'refused','https://www.trenitalia.com/lazio'),['**Check the 75 minutes and if transfers are included.** The official page doesn’t let programs in.']);
  assert.match(why('BIT','75 minutes.',{},'refused')[0],/can’t find “75 minutes”/,'its price is followed there: the page isn’t closed to programs, it only didn’t open today');
  assert.match(why('BIT','75 minutes.',{},'refused',{link:'Price list'})[0],/can’t find “75 minutes”/,'its price is behind a link of that page');
  assert.deepEqual(why('BIT','Airport not included. For one person only.'),['**Check if the airport is included.** The program can’t understand what the page says about the airport.','**Check “For one person only”.** The program can’t understand this: every website writes it in its own way.']);
  assert.equal(why('BIT','First to last day of the month. You need the transport card. Under 27s: €22.',{'€22':{url:BIT}})[0],'**Check “You need the transport card. Under 27s: €22”.** The program can’t understand this: every website writes it in its own way.','only the sentences about it');
  assert.deepEqual(why('BIT','75 minutes, transfers included.',{'75 minutes':{url:NEWS},transfers:{url:BIT}}),[`**Check the 75 minutes.** The program only finds this on [another page](${NEWS}), which may be out of date.`]);
  assert.deepEqual(why('BIT','75 minutes, transfers included.',{'75 minutes':{url:BIT},transfers:{url:BIT}}),[DONE]);
});
test('a rule written since the last check hasn’t been looked for yet, even if the price of its ticket is followed',()=>{
  const why=rules=>checks(write(city('Rome'),{prices:{'rome/bit':{labels:[]},'rome/r24':{labels:[]}},rules,pages:{}}),'BIT');
  assert.deepEqual(why({}),['**Check the 100 minutes.** The program hasn’t looked for this yet.']);
  assert.deepEqual(why({'rome/bit/100 minutes':{why:'absent'}}),['**Check the 100 minutes.** The program can’t find “100 minutes” on the official page: it may be written in another way.']);
});
test('under the list there’s what every word in brackets means',()=>{
  const top=write(city('Rome')).split('\n## ')[0], legend=top.split('\n\nIn brackets:\n\n')[1].trim().split('\n');
  assert.ok(top.indexOf('\n- [Rome](#rome)')<top.indexOf('\n\nIn brackets:'),'under the list, not above');
  assert.deepEqual(legend.map(l=>l.match(/^- \*\*(.+?)\*\*: .+\.$/)?.[1]),['price','duration','transfer rule','airport rule','rule on who can use it','other amount','rule on free travel','doubt']);
  const followed=write(city('Rome'),{prices:{'rome/bit':{labels:[]},'rome/r24':{labels:[]}},rules:{'rome/bit/100 minutes':{url:BIT,labels:[]},'rome/r24/24 hours':{url:DAY,labels:[]}},pages:{}});
  assert.doesNotMatch(followed,/In brackets/,'without a list there’s nothing to explain');
});
test('what has gone from its page is marked “Check now”, and the top says in which cities',()=>{
  const since='2027-01-02', c=city('Rome');c.items[1].watch={url:NEWS,link:'Price list'};
  const t=write(c,{prices:{'rome/bit':{labels:[],since,was:'1.5'},'rome/r24':{labels:[]}},rules:{'rome/bit/100 minutes':{why:'absent'},'rome/r24/24 hours':{url:`${NEWS} → Price list`,labels:[],since}},pages:{}});
  assert.deepEqual(checks(t,'BIT'),['**Check now: the price.** This was on the official page, but it’s been missing since 2 January 2027. It may have changed.','**Check the 100 minutes.** The program can’t find “100 minutes” on the official page: it may be written in another way.']);
  assert.deepEqual(checks(t,'Roma 24h'),[`**Check now: that it lasts 24 hours.** This was on [another page](${NEWS}), but it’s been missing since 2 January 2027. It may have changed.`]);
  assert.match(t,/\n\*\*To check: 3 things in 1 city\*\* \(1\sprice, 2\sdurations\), \*\*2 to check now\*\*\n\n- \[Rome\]\(#rome\): \*\*3\*\* \(1\sprice, 2\sdurations\), \*\*2 to check now\*\*\n/);assert.doesNotMatch(write(city('Rome')),/to check now/);
});
test('a price with a new one to accept or reject says which one, and once it has been decided the list knows straight away',()=>{
  const missing={labels:['BIT €'],since:'2027-01-02',was:'1.5',now:1.6}, price=(m,rejected,change)=>{const c=city('Rome');Object.assign(c.items[0],change);return checks(write(c,{prices:{'rome/bit':m,'rome/r24':{labels:[]}},rules:{'rome/bit/100 minutes':{url:BIT,labels:[]}},pages:{},rejected}),'BIT')[0]};
  assert.equal(price({...missing,sure:1}),'**Check now: the price.** On the official page it’s been €1.60 since 2 January 2027. Reply to the email to accept it or reject it.');
  assert.equal(price(missing),'**Check now: the price.** On the official page it’s been €1.60 since 2 January 2027. If it’s still like that at the next check, you’ll get an email.');
  assert.match(price({...missing,sure:1},undefined,{watch:NEWS}),/\*\* On \[another page\]\(.*\) it’s been €1\.60 since/);
  assert.equal(price({...missing,sure:1},undefined,{price:1.6}),DONE,'accepted, or corrected by hand');
  for(const no of[price({...missing,sure:1},{'rome/bit':'2027-01-03'}),price({...missing,sure:1,since:'2026-12-20'})])assert.equal(no,'**Check the price.** The program can’t find this price on the official page.','rejected, or checked by somebody since');
});
test('a page that no longer exists is something to check now, even if its price was followed until yesterday',()=>{
  const now=(watch,page)=>{const c=city('Rome');c.items[0].watch=watch;return checks(write(c,{prices:{'rome/bit':{labels:[],unread:'2027-01-02'},'rome/r24':{labels:[]}},rules:{'rome/bit/100 minutes':{url:BIT,labels:[]},'rome/r24/24 hours':{url:DAY,labels:[]}},pages:{[page]:{since:'2027-01-02',why:'gone'}}}),'BIT')[0]};
  assert.equal(now(undefined,BIT),'**Check now: the price.** The official page no longer exists.');
  assert.equal(now(NEWS,NEWS),`**Check now: the price.** The program looks for it on [another page](${NEWS}), which no longer exists.`);
  assert.equal(now(NEWS,BIT),'**Check now: the price.** The official page no longer exists.','the price is somewhere else, but the app opens this one');
});
test('a rule found on a page that may stay old isn’t among the sure ones: the sure pages are the ones where a price is followed',()=>{
  const why=(r24,url,watch)=>{const c=city('Rome');c.items[1].watch=watch;return checks(write(c,{prices:{'rome/bit':{labels:[]},'rome/r24':r24},rules:{'rome/r24/24 hours':{url,labels:[]}},pages:{}}),'Roma 24h')};
  assert.deepEqual(why({labels:[]},DAY),[DONE]);assert.deepEqual(why({labels:[]},`${DAY} → Price list`,{link:'Price list'}),[DONE]);assert.deepEqual(why({labels:[]},BIT),[DONE],'the page of another price of the same city');
  assert.deepEqual(why({why:'about'},DAY)[1],'**Check that it lasts 24 hours.** The official page may be out of date, so the program can’t be sure.','it can be an announcement, which stays as it is for ever');
});
test('what counts as one ride is in the table like a ticket, with the page where it can be checked',()=>{
  const rome=(text,rules,pages={},watch)=>{const c=city('Rome',{ride:text});c.items[0].watch=watch;return write(c,{prices:{'rome/bit':{labels:[]},'rome/r24':{labels:[]}},rules:{'rome/bit/100 minutes':{url:BIT,labels:[]},'rome/r24/24 hours':{url:DAY,labels:[]},'rome/one.ride/90 minutes':{why:'absent'},'rome/one.ride/transfers':{why:'absent'},...rules},pages})};
  const text='One ride: up to 90 minutes, transfers included.', row=['**One ride:** up to 90 minutes, transfers included.',`[open the page](${BIT})`], minutes={'rome/one.ride/90 minutes':{url:BIT,labels:[]}};
  assert.deepEqual(rows(rome(text,minutes))[0],[...row,'**Check if transfers are included.** The program can’t find anything about transfers next to the price on the official page.']);
  assert.deepEqual(rows(rome(text,{},{[BIT]:{why:'refused'}},'https://www.trenitalia.com/lazio'))[0],[...row,'**Check the 90 minutes and if transfers are included.** The official page doesn’t let programs in.']);
  assert.deepEqual(rows(rome(text,{...minutes,'rome/one.ride/transfers':{url:BIT,labels:['x']}}))[0],[...row,DONE]);
  assert.match(rome('One ride: a bus trip.'),/\n\nOne ride: a bus trip\.\n\nWhere to buy: /,'nothing in it to check');
});
test('the page to open for what counts as one ride: the one of the ticket that says the same things, or where the program has found all of it',()=>{
  const FARES='https://a.it/fares', TAP='https://a.it/tap', at=(transfers,minutes)=>Object.fromEntries(Object.entries({transfers,'90 minutes':minutes}).filter(([,url])=>url).map(([k,url])=>['rome/one.ride/'+k,{url,labels:[]}]));
  const page=(card,rules)=>{const c=city('Rome',{ride:'One ride: up to 90 minutes, transfers included.',tap:{price:1.5,note:card,url:TAP,watch:FARES}});
    return rows(write(c,{prices:{'rome/tap.price':{labels:[]},'rome/bit':{labels:[]},'rome/r24':{why:'about'}},rules,pages:{}}))[0][1].match(/^\[open the page\]\((.*)\)$/)[1]};
  assert.equal(page('Tap. Transfers included.',{}),TAP);assert.equal(page('Tap.',{}),BIT,'the page of a card often only says how to pay');
  assert.equal(page('Tap.',at(FARES,FARES)),FARES);assert.equal(page('Tap.',at(FARES)),BIT,'the minutes aren’t there: no use sending somebody to look again');
  assert.equal(page('Tap.',at(TAP)),TAP,'one of the pages the app opens talks about it');assert.equal(page('Tap.',at(DAY,DAY)),BIT,'that page may be out of date');
});
test('where public transport is free there’s no price to follow: a person has to check that it still is',()=>{
  const free={until:'2027-04-15',note:'Buses are free until 15 April 2027.',url:'https://www.example.com/free(1)'};
  const t=list(published({rome:city('Rome',{free}),milan:city('Milan')}),'who/prices');
  assert.deepEqual(rows(t)[0],['**Free:** Buses are free until 15 April 2027.','[open the page](https://www.example.com/free%281%29)','**Check if it’s still free.** There’s no price here for the program to look for.']);
  assert.doesNotMatch(t.split(/^## /m)[1],/Free:/);
});
test('the rest of what the app says about a city is in the list too',()=>{
  const t=list(published({rome:city('Rome',{doubt:'It usually changes in March.',air:[{name:'Ciampino',price:2.7,note:'Bus 520 | bus 720.',url:'https://a.it/air',go:'Stops'}],
    more:['Already use Urbi?','https://a.it/urbi(1)','See how'],tip:['Your hotel gives you a free ticket.','https://a.it/tip','Read more']}),milan:city('Milan',{more:['The 48-hour ticket is gone.']})}),'who/prices'), [milan,rome]=t.split(/^## /m).slice(1);
  assert.match(rome,/\n\nWhere to buy: At ticket machines\.\n\n/);assert.deepEqual(rows(t).at(-1).slice(0,2),['**Airport: Ciampino**<br>Bus 520 \\| bus 720.','[€2.70](https://a.it/air)'],'a | in the text doesn’t start a new column');
  assert.match(rome,/\n\n\*\*Worth checking:\*\* It usually changes in March\.\n\n\|/,'the same words as in the app, just above the table');assert.match(t,/\n- \[Rome\]\(#rome\): .* 1\sdoubt\)\n/,'it counts too');
  assert.match(rome,/\|\n\nAlso in the app: Already use Urbi\? \[See how\]\(https:\/\/a\.it\/urbi%281%29\)\n/);assert.match(rome,/\n\nAlso in the app: Your hotel gives you a free ticket\. \[Read more\]/);
  assert.match(milan,/\n\nAlso in the app: The 48-hour ticket is gone\.\n/);assert.doesNotMatch(t,/undefined|null|NaN/);
});
test('at the top the list says when the last automatic check was, how to read the last column, how to check and how often',()=>{
  const data=published({rome:city('Rome')}), top=state=>list(data,'who/prices',state).split('\n## ')[0];
  assert.match(top({checked:'2026-12-27',prices:{}}),/^# Prices and rules\n\n\*\*Last automatic check: 27 December 2026\.\*\*.*\[Check prices\]\(https:\/\/github\.com\/who\/prices\/actions\/workflows\/watch\.yml\)/);
  assert.match(top(),/The automatic check hasn’t run yet/);
  for(const words of[/\n- \*\*Check…\*\* /,/\n- \*\*✓ Nothing to check\*\* /,/\n- \*\*Check now\*\* /,/\n1\. Tap the price/,/\n4\. .*`"checked"`/,/every three months/,/once a year/])assert.match(top(),words);
});
test('the memory of the daily check ends up in the published list',t=>{
  const b=base(t);b.write('Price check',{'state.json':{prices:{'rome/bit':{labels:['BIT €']}},pages:{}}});
  assert.equal(b.publish().status,0);assert.match(b.read('PRICES.md'),/\n\| \*\*BIT\*\*.* \| \*\*Check the 100 minutes\.\*\* .* \|\n/,'its price is followed, its duration isn’t');
});
test('a rejected price ends up in the published list too',t=>{
  const b=base(t);b.write('Reply',{'state.json':{prices:{'rome/bit':{labels:['BIT €'],since:'2027-01-02',was:'1.5',sure:1,now:1.6}},pages:{}},'rejected.json':{'rome/bit':'2027-01-03'}});
  assert.equal(b.publish().status,0);assert.match(b.read('PRICES.md'),/\n\| \*\*BIT\*\*.* \| \*\*Check the price\.\*\* The program can’t find this price on the official page\./);
});
test('links to a city inside the page work with spaces and accents',()=>{
  assert.deepEqual(['Rome','San Marino','Andorra la Vella','Chișinău','Reykjavík'].map(anchor),['rome','san-marino','andorra-la-vella','chi%C8%99in%C4%83u','reykjav%C3%ADk']);
});
