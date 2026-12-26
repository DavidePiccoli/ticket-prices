import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile,spawnSync} from 'node:child_process';
import {chmodSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {browser,compare,forbidden,has,notice,report,textOf,toRead,visit} from './watch.mjs';

test('robots.txt: it follows the rules written for everybody',()=>{
  const r='User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nUser-agent: other\nDisallow: /private/ # secret\nDisallow: /*?s=\nDisallow: /*.pdf$\nAllow: /private/fares\nDisallow:\n';
  assert.equal(forbidden(r,'https://a.it/tickets'),false);assert.equal(forbidden(r,'https://a.it/private/x'),true);assert.equal(forbidden(r,'https://a.it/private/fares/1'),false,'the longer rule wins');
  assert.equal(forbidden(r,'https://a.it/search?s=1'),true);assert.equal(forbidden(r,'https://a.it/fares.pdf'),true);assert.equal(forbidden(r,'https://a.it/fares.pdf?v=2'),false);
  assert.equal(forbidden('User-agent: *\nDisallow: /','https://a.it/'),true);assert.equal(forbidden('User-agent: GPTBot\nDisallow: /','https://a.it/'),false);
  assert.equal(forbidden('','https://a.it/'),false);assert.equal(forbidden('<!DOCTYPE html><p>Not found','https://a.it/'),false);
});
test('of a page’s code only the text people read is left',()=>{
  assert.equal(textOf('<head><title>Fares</title><style>a{width:1.50px}</style></head><script>let p="9.90"</script><!-- 8.80 --><p>Single&nbsp;ticket <b>&euro;1.50</b><br>24h: &#8364;&#x38;.50</p>'),'Fares Single ticket €1.50 24h: €8.50');
});
test('a page of open data is read like any other, with its signs written as codes and its quotes',()=>{
  const page=textOf('[{"TICKET": "Airport", "FARE": "14\\u20ac"}, {"totalCost":185}]');
  assert.equal(has(page,14),true);assert.equal(has(page,4),false);
  const x=text=>followed(passes({price:1.85,watch:{text:[text]}},[{'https://a.it/app':page}]));
  assert.deepEqual(x('totalCost:185'),['rome/x']);assert.deepEqual(x('totalCost:18'),[]);
});
test('it recognises a price however it’s written',()=>{
  for(const[t,n,cur]of[['BIT €1.50',1.5],['BIT 1,50 €',1.5],['BIT € 1,5',1.5],['EUR 1.50 each',1.5],['costa 10 €',10],['costa €10',10],['costa 10,00 euro',10],['10.00',10],['£3.00',3,'GBP'],['£3 single',3,'GBP'],
    ['Enkeltbiljett 44 kr',44,'SEK'],['44:-',44,'SEK'],['kr 44',44,'NOK'],['NOK 44,-',44,'NOK'],['30 DKK',30,'DKK'],['CHF 4.60',4.6,'CHF'],['3 750 Ft',3750,'HUF'],['3.750 HUF',3750,'HUF'],['3,750 forints',3750,'HUF'],['3750 Ft',3750,'HUF'],
    ['40 Kč',40,'CZK'],['CZK 40',40,'CZK'],['4,40 zł',4.4,'PLN'],['5 lei',5,'RON'],['5.00 RON',5,'RON'],['ISK 730',730,'ISK'],['100 Lekë',100,'ALL'],['8 грн',8,'UAH'],['75 ₽',75,'RUB'],['75 руб.',75,'RUB'],['35 ден',35,'MKD'],['1.80 KM',1.8,'BAM'],['1,20 руб.',1.2,'BYN'],
    ['1-2 * 6.00 10.20 10.80 18.40',10.8,'CHF'],['1-2 82.00 136.00',82,'CHF'],['24 9.60 15.80',9.6,'CHF'],['constituie 7,0 lei',7,'MDL'],['betaler 495 kroner for',495,'NOK'],['2070 krónur',2070,'ISK'],['Cijena: 30 eura',30],['2 500 Ft Read',2500,'HUF']])
    assert.equal(has(t,n,cur),true,`${n} in “${t}”`);
});
test('it doesn’t take another number for a price',()=>{
  for(const[t,n,cur]of[['11.50 €',1.5],['€1.505',1.5],['1.5.2027',1.5],['valid for 10 days, from line 10',10],['110 €',10],['10.50 €',10],['€10.50',10],['€100',10],['13 750 Ft',3750,'HUF'],['call 44 55 66',44,'SEK'],['144 kr',44,'SEK'],['3 750 Ft',750,'HUF'],['12 500,00 Ft',500,'HUF'],['version 7,0',7,'MDL'],['30 euronics',30],['','1.5']])
    assert.equal(has(t,n,cur),false,`${n} in “${t}”`);
});

// a tiny database: one city, one page with two prices and one page with a planned increase
const DATA={cities:[{id:'rome',name:'Rome',checked:'2027-01-01',items:[{id:'bit',name:'BIT',price:1.5,url:'https://a.it/1'},{id:'r24',name:'Roma 24h',price:8.5,url:'https://a.it/1'},{id:'month',name:'Monthly pass',price:[35,'2027-01-10',40],url:'https://a.it/2'},{id:'taxi',name:'Taxi',price:55,about:1,url:'https://a.it/2'}]}]};
const whole=x=>typeof x==='string'?{text:x,whole:true}:x;
const NEW={prices:{},pages:{}}, names=l=>l.map(x=>x.name);
const on=(data,state,today,pages)=>compare(data,state,new Map(Object.entries(pages).map(([u,x])=>[u,whole(x)])),today);
const day=(state,today,one,two='Pass 35 €')=>on(DATA,state,today,{'https://a.it/1':one,'https://a.it/2':two});
const followed=r=>Object.keys(r.state.prices).filter(k=>r.state.prices[k].labels), why=(r,k)=>r.state.prices['rome/'+k]?.why;

test('a price never found on its page doesn’t set anything off, and it says why it can’t be followed',()=>{
  const r=day(NEW,'2027-01-02','BIT €1.50');
  assert.deepEqual(followed(r),['rome/bit','rome/month']);assert.equal(why(r,'r24'),'absent');assert.equal(why(r,'taxi'),'about');assert.deepEqual(r.changed,[]);
  assert.deepEqual(day(r.state,'2027-01-03','BIT €1.50').changed,[]);
  for(const x of['forbidden','refused','unreachable'])assert.equal(why(day(NEW,'2027-01-02',{why:x}),'bit'),x);
  assert.equal(why(day(NEW,'2027-01-02',{text:'Are you a robot?',whole:false}),'bit'),'refused','almost nothing to read');
  assert.equal(why(day(NEW,'2027-01-02',{gone:true}),'bit'),'gone');
});
test('a price that was there and is missing for two days has to be checked',()=>{
  const a=day(NEW,'2027-01-02','BIT €1.50, 24h €8.50'), b=day(a.state,'2027-01-03','BIT €2.00, 24h €8.50'), c=day(b.state,'2027-01-04','BIT €2.00, 24h €8.50');
  assert.deepEqual(names(b.changed),[],'the first day it could be a hiccup');assert.deepEqual(names(c.changed),['BIT']);assert.equal(c.changed[0].since,'2027-01-03');
  assert.deepEqual(names(day(b.state,'2027-01-03','BIT €2.00, 24h €8.50').changed),[],'checking twice on the same day doesn’t count as two');
  const d=day(c.state,'2027-01-05','BIT €1.50, 24h €8.50');assert.deepEqual(d.changed,[],'it’s back');assert.equal(d.state.prices['rome/bit'].since,undefined);
});
test('it notices a price that changes even if the same amount is somewhere else on the page',()=>{
  const two=(first,second)=>{let s=day(NEW,'2027-01-02',first).state;s=day(s,'2027-01-03',second).state;return names(day(s,'2027-01-04',second).changed)};
  assert.deepEqual(two('Single ticket €1.50. Night bus €1.50. Day €8.50','Single ticket €2.00. Night bus €1.50. Day €8.50'),['BIT']);
  assert.deepEqual(two('30 minutes: 1,00 € 90 minutes: 1,50 € 24 hours: 8,50 €','30 minutes: 1,50 € 90 minutes: 2,00 € 24 hours: 8,50 €'),['BIT'],'every fare goes up one step');
  assert.deepEqual(two('Zone A 1.50 2.00 8.50. Zone B 1.50 3.00 9.50','Zone A 1.50 2.00 8.90. Zone B 1.50 3.00 8.50'),['Roma 24h'],'in a table too');
});
test('new words around the same price, or new tickets next to it, are not a change',()=>{
  const same=(first,second)=>{const a=day(NEW,'2027-01-02',first), b=day(a.state,'2027-01-03',second);assert.deepEqual(Object.keys(b.state.prices).filter(k=>b.state.prices[k].since),[],second)};
  same('Single ticket €1.50. Day €8.50','One ride costs €1.50, a whole day €8.50');
  same('Single ticket €1.50. Day €8.50','NEW! Ten rides €13. Single ticket: €1.50. Family €12. Day – €8.50');
  same('Single ticket €1.50. Day €8.50','Single ticket on board €3. Single ticket €1.50. Day €8.50');
});
test('if the page can’t be read everything stays as it was the day before',()=>{
  const no={why:'unreachable'}, a=day(NEW,'2027-01-02','BIT €1.50, 24h €8.50'), b=day(a.state,'2027-01-03','BIT €2.00, 24h €8.50'), c=day(b.state,'2027-01-04',no), d=day(c.state,'2027-01-05','BIT €2.00, 24h €8.50'), e=day(d.state,'2027-01-06',no);
  assert.deepEqual(c.changed,[],'seen missing only once');assert.deepEqual(names(d.changed),['BIT']);assert.deepEqual(names(e.changed),['BIT'],'the notice stays');
  assert.equal(d.state.prices['rome/r24'].unread,undefined);
});
test('a price it hasn’t been able to read for two weeks is no longer followed, and it says so',()=>{
  const no={why:'refused'};let s=day(NEW,'2027-01-02','BIT €1.50, 24h €8.50').state;
  s=day(s,'2027-01-03',no).state;s=day(s,'2027-01-17',no).state;assert.ok(s.prices['rome/bit'].labels,'fourteen days');
  const r=day(s,'2027-01-18',no);assert.deepEqual(r.state.prices['rome/bit'],{why:'refused'});
  assert.deepEqual(followed(day(r.state,'2027-01-19','BIT €1.50, 24h €8.50')),['rome/bit','rome/r24','rome/month'],'it starts again by itself');
});
test('of a page read only in part, what is there counts and what isn’t there stays unknown',()=>{
  const part=text=>({text,whole:false}), a=day(NEW,'2027-01-02',part('BIT €1.50'));assert.deepEqual(followed(a),['rome/bit','rome/month']);
  const b=day(day(NEW,'2027-01-02','One ride: BIT €1.50, 24h €8.50').state,'2027-01-03',part('One ride: BIT €1.50'));assert.equal(b.state.prices['rome/r24'].since,undefined);
  const c=day(b.state,'2027-01-04',part('One ride: BIT €2.00'));assert.equal(c.state.prices['rome/bit'].since,'2027-01-04','the new price is there to be seen');
});
test('a price corrected by a person that isn’t on the page has to be checked: it can be a typing mistake',()=>{
  const s=day(NEW,'2027-01-02','BIT €1.50, 24h €8.50').state, wrong=structuredClone(DATA);wrong.cities[0].items[0].price=2.2;
  const pages={'https://a.it/1':'BIT €2.00, 24h €8.50','https://a.it/2':'Pass 35 €'};
  assert.deepEqual(names(on(wrong,on(wrong,s,'2027-01-03',pages).state,'2027-01-04',pages).changed),['BIT']);
});
test('if a person has checked the city since it went missing and has left that price, they’re right',()=>{
  const rome=(checked,price=1.5)=>({cities:[{...DATA.cities[0],checked,items:[{...DATA.cities[0].items[0],price}]}]}), pass=(d,state,today,text)=>on(d,state,today,{'https://a.it/1':text});
  let s=pass(rome('2027-01-01'),NEW,'2027-01-02','BIT €1.50').state;s=pass(rome('2027-01-01'),s,'2027-01-03','BIT €2.00').state;
  const b=pass(rome('2027-01-01'),s,'2027-01-04','BIT €2.00');assert.deepEqual(names(b.changed),['BIT']);
  assert.deepEqual(names(pass(rome('2027-01-03'),b.state,'2027-01-05','BIT €2.00').changed),['BIT'],'checked on the day it went missing: maybe before it changed');
  const ok=pass(rome('2027-01-05'),b.state,'2027-01-05','BIT €2.00');assert.deepEqual(ok.changed,[]);assert.deepEqual(ok.state.prices,{'rome/bit':{why:'absent'}});
  const right=pass(rome('2027-01-05',2),b.state,'2027-01-05','BIT €2.00');assert.deepEqual(followed(right),['rome/bit']);assert.equal(right.state.prices['rome/bit'].since,undefined);
  const wrong=pass(rome('2027-01-05',2.2),b.state,'2027-01-05','BIT €2.00');assert.deepEqual(wrong.changed,[]);
  assert.deepEqual(names(pass(rome('2027-01-05',2.2),wrong.state,'2027-01-06','BIT €2.00').changed),['BIT'],'corrected, but with a typing mistake');
});
test('if too many prices go missing together the problem is in the check, not in the prices',()=>{
  const many={cities:[{id:'x',name:'X',checked:'2027-01-01',items:Array.from({length:12},(_,i)=>({id:'t'+i,name:'T'+i,price:i+1.25,url:'https://a.it/1'}))}]}, page=n=>({'https://a.it/1':Array.from({length:n},(_,i)=>`Ticket ${'abcdefghilmn'[i].repeat(4)} €${i+1}.25`).join(' ')});
  const s=on(many,NEW,'2027-01-02',page(12)).state;
  assert.equal(Object.values(on(many,s,'2027-01-03',page(9)).state.prices).filter(x=>x.since).length,3);
  assert.throws(()=>on(many,s,'2027-01-03',page(4)),/8 prices out of 12/);
});
test('in the weeks around an increase that is already written both the old and the new price are fine',()=>{
  let s=day(NEW,'2026-12-28','BIT €1.50','Pass 35 €').state;
  s=day(s,'2027-01-02','BIT €1.50','Pass 40 €').state;assert.deepEqual(day(s,'2027-01-03','BIT €1.50','Pass 40 €').changed,[]);
  s=day(s,'2027-01-20','BIT €1.50','Pass 35 €').state;assert.deepEqual(day(s,'2027-01-21','BIT €1.50','Pass 35 €').changed,[]);
  s=day(s,'2027-02-20','BIT €1.50','Pass 35 €').state;assert.deepEqual(names(day(s,'2027-02-21','BIT €1.50','Pass 35 €').changed),['Monthly pass']);
});
test('a page that no longer exists has to be reported, because in the app its link leads nowhere',()=>{
  const no={gone:true}, a=day(NEW,'2027-01-02','BIT €1.50',no), b=day(a.state,'2027-01-03','BIT €1.50',no);
  assert.deepEqual(a.gone,[]);assert.deepEqual(b.gone,[{url:'https://a.it/2',since:'2027-01-02',id:'rome',city:'Rome'}]);
  assert.deepEqual(day(b.state,'2027-01-04','BIT €1.50').gone,[]);
});
test('cities and tickets removed from the database disappear from the memory of the check too',()=>{
  const r=day({prices:{'rome/old':{labels:[]},'naples/x':{labels:[]}},pages:{'https://a.it/old':{since:'2027-01-01'}}},'2027-01-02','BIT €1.50');
  assert.deepEqual(Object.keys(r.state.prices),['rome/bit','rome/r24','rome/month','rome/taxi']);assert.deepEqual(r.state.pages,{});
});

// ---------------------------------------------------------------- "watch": another page, a link to follow, words to look for
const one=(x,other={})=>({cities:[{id:'rome',name:'Rome',checked:'2027-01-01',items:[{id:'x',name:'X',url:'https://a.it/app',...x}],...other}]});
const passes=(x,pages)=>{let s=NEW, r;pages.forEach((p,i)=>{r=on(one(x),s,`2027-01-0${i+1}`,p);s=r.state});return r};
test('with "watch" it reads another page, and still makes sure the app’s link leads somewhere',()=>{
  const x={price:1.5,watch:'https://b.it/fares'}, good={'https://a.it/app':'Welcome','https://b.it/fares':'Single €1.50'};
  assert.deepEqual([...toRead(one(x),'2027-01-01').keys()],['https://a.it/app','https://b.it/fares']);
  assert.deepEqual(followed(passes(x,[good])),['rome/x']);
  assert.deepEqual(names(passes(x,[good,{...good,'https://b.it/fares':'Single €2.00'},{...good,'https://b.it/fares':'Single €2.00'}]).changed),['X']);
  assert.deepEqual(passes(x,[good,{...good,'https://a.it/app':{gone:true}},{...good,'https://a.it/app':{gone:true}}]).gone.map(g=>g.url),['https://a.it/app']);
  assert.deepEqual(passes(x,[good,{...good,'https://b.it/fares':{gone:true}},{...good,'https://b.it/fares':{gone:true}}]).gone.map(g=>g.url),['https://b.it/fares'],'without its page it can’t follow the price');
});
test('with a link to follow, the page is the one behind that link',()=>{
  const x={price:1.5,watch:{link:'Price list'}}, r=toRead(one(x),'2027-01-01');
  assert.deepEqual([...r.keys()],['https://a.it/app']);assert.deepEqual([...r.get('https://a.it/app').keys()],['Price list']);
  assert.deepEqual(followed(passes(x,[{'https://a.it/app → Price list':'Single €1.50'}])),['rome/x']);
  assert.deepEqual(names(passes(x,[{'https://a.it/app → Price list':'Single €1.50'},{'https://a.it/app → Price list':''},{'https://a.it/app → Price list':''}]).changed),['X'],'the link isn’t there any more');
});
test('approximate, free or worked-out prices can be followed through the words of a page',()=>{
  const x={price:2.12,about:1,watch:{text:['1,21','per KM: 0,227']}}, page=t=>({'https://a.it/app':t});
  assert.deepEqual(followed(passes(x,[page('Base € 1,21  Per km:\n0,227')])),['rome/x']);
  assert.deepEqual(names(passes(x,[page('Base € 1,21 per km: 0,227'),page('Base € 1,25 per km: 0,227'),page('Base € 1,25 per km: 0,227')]).changed),['X']);
  assert.deepEqual(followed(passes({price:0,watch:{text:['free of charge']}},[page('Trams are free of charge')])),['rome/x']);
  assert.equal(passes({price:0},[page('Trams are free of charge, 0.00 €')]).state.prices['rome/x'].why,'about');
  for(const t of['T-Month: 30.50?','T-Month: 300?','Extra-T-Month: 30?'])assert.equal(passes({price:30,watch:{text:['T-Month: 30']}},[page(t)]).state.prices['rome/x'].why,'absent',t);
  assert.deepEqual(followed(passes({price:5.5,about:1,watch:'https://a.it/app'},[page('Train €5.50')])),['rome/x'],'approximate, but the page has it');
});
test('when the price depends on the day, one text or the other will do',()=>{
  const changed=(...days)=>names(passes({price:4,watch:{text:['Adult 4,00 EUR | Adult 3,00 EUR','28 km']}},days.map(n=>({'https://a.it/app':`07:46 28 km Adult ${n} EUR`}))).changed);
  assert.deepEqual(changed('4,00','3,00','3,00'),[],'a Friday and the weekend');
  assert.deepEqual(changed('4,00','4,20','4,20'),['X']);
});

test('a page that may stay old is watched, but a person is still asked to have a look every three months',()=>{
  const on=today=>compare(one({price:1.5,watch:{url:'https://b.it/news',remind:1}}),NEW,new Map([['https://a.it/app',whole('Welcome')],['https://b.it/news',whole('Single €1.50')]]),today);
  assert.deepEqual(followed(on('2027-04-01')),['rome/x']);assert.deepEqual(on('2027-04-01').byHand,[]);
  assert.deepEqual(on('2027-04-02').byHand,[{id:'rome',city:'Rome',names:['X']}]);
});

// ---------------------------------------------------------------- the notice
test('the notice says the city, the ticket, the price in the app and where to look',()=>{
  const t=notice({changed:[{id:'rome',city:'Rome',name:'BIT',amount:'€1.50',url:'https://a.it/1',since:'2027-01-03'}],gone:[{url:'https://a.it/2',since:'2027-01-02',id:'rome',city:'Rome'}],byHand:[{id:'san-marino',city:'San Marino',names:['Single','Pass']}]},'who/prices');
  assert.match(t,/Rome.*BIT.*€1\.50.*\[open\]\(https:\/\/a\.it\/1\).*\[edit\]\(https:\/\/github\.com\/who\/prices\/edit\/main\/cities\/rome\.json\)/);
  assert.match(t,/https:\/\/a\.it\/2/);
  assert.match(t,/San Marino.*Single, Pass.*\[prices\]\(https:\/\/github\.com\/who\/prices\/blob\/main\/PRICES\.md#san-marino\).*\[edit\]/);
});
test('the prices only a person can check come back every three months',()=>{
  const on=(checked,today)=>compare({cities:[{...DATA.cities[0],checked}]},NEW,new Map([['https://a.it/1',whole('BIT €1.50')],['https://a.it/2',whole('Pass 40 €')]]),today).byHand;
  assert.deepEqual(on('2026-12-23','2027-03-23'),[]);
  assert.deepEqual(on('2026-12-23','2027-03-24'),[{id:'rome',city:'Rome',names:['Roma 24h','Taxi']}]);
  assert.deepEqual(on('2027-03-24','2027-03-24'),[]);
});

// ---------------------------------------------------------------- visiting made-up websites on this computer
async function website(t,pages){
  const asked=[], server=createServer((q,r)=>{
    asked.push(q.url);const p=pages[q.url]??{status:404};
    r.writeHead(p.status??200,{'content-type':p.type??'text/html; charset=utf-8',...p.to&&{location:p.to}});r.end(typeof p==='string'?p:p.body);
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  t.after(()=>{server.closeAllConnections();server.close()});
  return{asked,home:`http://127.0.0.1:${server.address().port}`};
}
const LONG='<p>Fares and passes for buses and trams. </p>'.repeat(40);
const enough=t=>has(t,1.5);
// what has been read of each page: its whole text, [its text] if only in part, or why not
const said=x=>x.gone?'gone':x.why?x.why:x.whole?x.text:[x.text];
const round=async(home,list,{chrome=async()=>LONG,day=0}={})=>{const r=await visit(new Map(list.map(u=>[home+u,new Map([['',enough]])])),{chrome,day,pause:0});return list.map(u=>said(r.get(home+u)))};

test('it opens the browser only for the pages where the price can’t be seen straight away',async t=>{
  const s=await website(t,{'/a/fixed':'<p>BIT €1.50</p>','/a/drawn':'<div></div>'}), opened=[];
  const r=await round(s.home,['/a/fixed','/a/drawn'],{chrome:async u=>{opened.push(u);return'<b>1,50 €</b>'}});
  assert.equal(r[0],'BIT €1.50');assert.match(r[1],/1,50 €/);
  assert.deepEqual(opened,[s.home+'/a/drawn']);assert.deepEqual(s.asked,['/robots.txt','/a/fixed','/a/drawn']);
});
test('it doesn’t open what the website doesn’t want opened',async t=>{
  const no=await website(t,{'/robots.txt':'User-agent: *\nDisallow: /no','/no/x':'€1.50','/yes/x':'€1.50'});
  assert.deepEqual(await round(no.home,['/no/x','/yes/x']),['forbidden','€1.50']);assert.deepEqual(no.asked,['/robots.txt','/yes/x']);
  const broken=await website(t,{'/robots.txt':{status:500},'/1/x':'€1.50'});
  assert.deepEqual(await round(broken.home,['/1/x']),['unreachable']);assert.deepEqual(broken.asked,['/robots.txt'],'without knowing the rules it stays out');
});
test('after a refusal it leaves the website alone until the next day, and starts again from another page',async t=>{
  const other=await website(t,{'/':'Are you a robot?'}), away=other.home.replace('127.0.0.1','localhost')+'/';
  for(const[no,name]of[[{status:403},'refused'],[{status:429},'refused'],[{status:202,body:''},'refused'],[{status:503},'unreachable'],[{status:302,to:away},'refused'],['<title>Radware Page</title><p>Verifying your browser before proceeding... Incident ID: 1','refused']]){
    const s=await website(t,{'/1/x':no,'/2/x':'€1.50','/3/x':'€1.50'});
    assert.deepEqual(await round(s.home,['/1/x','/2/x','/3/x']),[name,name,name]);assert.deepEqual(s.asked,['/robots.txt','/1/x']);
    assert.deepEqual(await round(s.home,['/1/x','/2/x','/3/x'],{day:4}),[name,'€1.50','€1.50']);
  }
});
test('it recognises a page that no longer exists, even if the website sends you back to its home page',async t=>{
  const s=await website(t,{'/fares/gone':{status:410},'/bus/airport':{status:302,to:'/en'},'/en':LONG,'/fares/moved':{status:301,to:'/tickets/new'},'/tickets/new':'€1.50'});
  assert.deepEqual(await round(s.home,['/fares/old','/fares/gone','/bus/airport','/fares/moved']),['gone','gone','gone','€1.50']);
});
test('an almost empty page, a website that is down or a browser that doesn’t start are not a missing price',async t=>{
  const s=await website(t,{'/a/empty':'<p>Loading</p>','/a/real':LONG}), broken=async()=>{throw new Error('no browser')};
  const part=async(...a)=>{const[r]=await round(s.home,...a);assert.ok(Array.isArray(r),'read only in part');return r[0]};
  assert.match(await part(['/a/empty'],{chrome:async()=>'<p>Are you a robot?</p>'}),/robot/);
  for(const chrome of[broken,async()=>'',async()=>'<p>Are you a robot?</p>'])assert.match(await part(['/a/real'],{chrome}),/Fares and passes/);
  assert.match((await round(s.home,['/a/real']))[0],/Fares and passes/,'this one can be read, and the price isn’t there');
  assert.deepEqual(await round('http://127.0.0.1:9',['/a/real']),['unreachable']);
});
const absent=program=>spawnSync(program,['--version']).error?`${program} isn’t on this computer`:false;
const PDF='%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F 12 Tf 20 50 Td (Single ticket 1.50) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>';
test('it reads price lists in PDF too',{skip:absent('pdftotext')},async t=>{
  const s=await website(t,{'/list':{type:'application/pdf',body:PDF}});
  assert.match((await round(s.home,['/list'],{chrome:()=>assert.fail('no browser for a PDF')}))[0],/Single ticket 1\.50/);
});
test('it follows a link by its words, so a new price list with another address is found by itself',{skip:absent('pdftotext')},async t=>{
  const pages={'/t/fares':'<a href="/map.pdf">Map</a> <a class="x" href="files/2026.pdf?a=1&amp;b=2"><b>Price</b> list\n2026</a>','/t/files/2026.pdf?a=1&b=2':{type:'application/octet-stream',body:PDF},'/t/drawn':LONG,'/new.pdf':{type:'application/pdf',body:PDF},'/t/none':LONG}, s=await website(t,pages);
  const follow=async(u,words,chrome=async()=>LONG)=>{const k=s.home+u, r=await visit(new Map([[k,new Map([[words,enough]])]]),{chrome,pause:0});return said(r.get(`${k} → ${words}`))};
  assert.match(await follow('/t/fares','price LIST'),/Single ticket 1\.50/);assert.match(await follow('/t/fares','2026.pdf'),/1\.50/,'its address counts too');
  assert.match(await follow('/t/drawn','Price list',async()=>'<a href=\'/new.pdf\'>Price list</a>'),/1\.50/,'drawn by the browser');
  assert.equal(await follow('/t/none','Price list'),'','the page is there and the link isn’t');
  pages['/t/fares']='<a href="/old">Price list 2026</a> <a href="/new.pdf">Price list 2027</a> <a href="/old">Price list 2026</a>';pages['/old']='€1.40';
  assert.match(await follow('/t/fares','Price list'),/1\.40.*1\.50/,'this year’s and next year’s, together');
  pages['/t/fares']='<a href="/no.pdf">Price list</a>';assert.equal(await follow('/t/fares','Price list'),'unreachable','a broken link isn’t a missing price');
});
test('before following a link to another website it reads that website’s rules',async t=>{
  const files=await website(t,{'/robots.txt':'User-agent: *\nDisallow: /secret','/secret/list':'€1.50','/open/list':'€1.50'}), s=await website(t,{'/t/fares':`<a href="${files.home}/secret/list">Old list</a><a href="${files.home}/open/list">New list</a>`});
  const k=s.home+'/t/fares', r=await visit(new Map([[k,new Map([['Old list',enough],['New list',enough]])]]),{chrome:async()=>LONG,pause:0});
  assert.equal(said(r.get(k+' → Old list')),'forbidden');assert.equal(said(r.get(k+' → New list')),'€1.50');assert.deepEqual(files.asked.filter(u=>u!=='/robots.txt'),['/open/list']);
});
test('the real browser also reads the prices a page writes by itself',{skip:absent('google-chrome')},async t=>{
  const s=await website(t,{'/a/live':'<p id="p"></p><script>setTimeout(()=>p.textContent="Single "+(3/2).toFixed(2)+" €",300)</script>'});
  assert.match(textOf(await browser(s.home+'/a/live')),/Single 1\.50 €/);
});

// ---------------------------------------------------------------- the notice on GitHub
const withNotice=(open,r)=>{const done=[];report(r,'who/prices',(...a)=>{done.push(a.join(' '));return a[1]==='list'?JSON.stringify(open):''});return done.slice(1)};
const LINE={id:'rome',city:'Rome',name:'BIT',amount:'€1.50',url:'https://a.it/1',since:'2027-01-03'}, EMPTY={changed:[],gone:[],byHand:[]}, ONE={...EMPTY,changed:[LINE]}, TWO={...EMPTY,changed:[LINE,{...LINE,name:'Roma 24h'}]};
test('it writes only once for each price, and closes the notice when everything is fine',()=>{
  const open=[{number:3,title:'Something else',body:''},{number:7,title:'Prices to check',body:notice(ONE,'who/prices').replaceAll('\n','\r\n')}];
  assert.deepEqual(withNotice([],EMPTY),[]);
  assert.match(withNotice([],ONE).join(),/^issue create .*BIT.*--assignee who$/s);
  assert.deepEqual(withNotice(open,ONE),[],'nothing new');
  const two=withNotice(open,TWO);
  assert.match(two[0],/^issue edit 7 .*BIT.*Roma 24h/s);assert.match(two[1],/^issue comment 7 .*Roma 24h/s);assert.doesNotMatch(two[1],/BIT/);assert.equal(two.length,2);
  const fewer=withNotice([{...open[1],body:notice(TWO,'who/prices')}],ONE);
  assert.match(fewer.join(),/^issue edit 7 /);assert.equal(fewer.length,1,'one has been corrected: no need to say it');
  assert.match(withNotice(open,EMPTY).join(),/^issue close 7 /);
});

// ---------------------------------------------------------------- the whole program, a few days in a row
test('from the first day to the notice on GitHub',{skip:absent('google-chrome')},async t=>{
  const pages={'/t/bit':LONG+'BIT €1.50'}, s=await website(t,pages), here=mkdtempSync(join(tmpdir(),'watch-'));t.after(()=>rmSync(here,{recursive:true}));
  writeFileSync(join(here,'data.json'),JSON.stringify({cities:[{id:'rome',name:'Rome',checked:'2027-01-01',items:[{id:'bit',name:'BIT',price:1.5,url:s.home+'/t/bit'}]}]}));
  writeFileSync(join(here,'gh'),'#!/bin/sh\necho "$@" >> gh.txt\n[ "$2" = list ] && cat open.json\nexit 0\n');chmodSync(join(here,'gh'),0o755);
  const open=l=>writeFileSync(join(here,'open.json'),JSON.stringify(l));open([]);
  const pass=day=>promisify(execFile)(process.execPath,[join(import.meta.dirname,'watch.mjs')],{cwd:here,env:{...process.env,PATH:here+':'+process.env.PATH,NOW:day+'T05:00:00Z',PAUSE:0,GITHUB_REPOSITORY:'who/prices'}});
  const state=()=>JSON.parse(readFileSync(join(here,'state.json'),'utf8')).prices['rome/bit'], gh=()=>readFileSync(join(here,'gh.txt'),'utf8');
  assert.match((await pass('2027-01-02')).stdout,/1 page out of 1 read, 1 price out of 1 followed/);assert.ok(state().labels);
  pages['/t/bit']=LONG+'BIT €2.00';await pass('2027-01-03');assert.equal(state().since,'2027-01-03');assert.doesNotMatch(gh(),/create/);
  await pass('2027-01-04');assert.match(gh(),/issue create .*Rome.*BIT.*€1\.50/s);
  open([{number:7,title:'Prices to check',body:'- x'}]);pages['/t/bit']=LONG+'BIT €1.50';await pass('2027-01-05');assert.equal(state().since,undefined);assert.match(gh(),/issue close 7/);
  // if no page can be read, silence would look like “all fine”
  const before=readFileSync(join(here,'state.json'),'utf8');pages['/t/bit']={status:503};
  await assert.rejects(pass('2027-01-06'),e=>/^::error .*only 0 pages out of 1/m.test(e.stdout));assert.equal(readFileSync(join(here,'state.json'),'utf8'),before);
});
