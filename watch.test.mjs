import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile,spawnSync} from 'node:child_process';
import {chmodSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {browser,compare,forbidden,has,notice,report,saying,textOf,toRead,visit} from './watch.mjs';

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
test('it recognises how long a ticket lasts in the languages of the 52 cities',()=>{
  for(const[t,n,unit]of[['100 minutes from first validation',100,'minute'],['valido 100 minuti dalla prima timbratura',100,'minute'],['90-Minuten-Karte',90,'minute'],['BIT 100’ € 1,50',100,'minute'],['75 min. € 2,40',75,'minute'],['valabil 120 de minute',120,'minute'],['90 perces jegy',90,'minute'],['διάρκειας 90 λεπτών',90,'minute'],['Билет 30 мин.',30,'minute'],['90 хвилин',90,'minute'],['80 minuuttia',80,'minute'],['90 minūšu biļete',90,'minute'],['75 mínútur',75,'minute'],['60 minučių',60,'minute'],
    ['valable 1h30',90,'minute'],['1 h 30 min',90,'minute'],['1.5 hours',90,'minute'],['1,5 Stunden',90,'minute'],['1 hour 20 minutes',80,'minute'],['1 Stunde',60,'minute'],['2 hours',120,'minute'],['60 minutos',1,'hour'],['120 Minuten',2,'hour'],
    ['Roma 24 ore',24,'hour'],['24h',24,'hour'],['24 hours 72 hours 7 days',24,'hour'],['24-Stunden-Karte',24,'hour'],['24 Std.',24,'hour'],['1 uurkaart',1,'hour'],['24-timmarsbiljett',24,'hour'],['24-timersbillett',24,'hour'],['24 órás jegy',24,'hour'],['24ωρο εισιτήριο',24,'hour'],['24 sata',24,'hour'],['72 часа',72,'hour'],['24-godzinny',24,'hour'],['24 val.',24,'hour'],['24 stundu biļete',24,'hour'],['ticket 24 heures',24,'hour'],['48 horas',48,'hour'],['72 hod.',72,'hour'],['24 h',24,'hour'],['1 h 2,40 €',1,'hour'],['90 minut ali 24 ur',24,'hour'],['24 orë',24,'hour'],['24 tundi',24,'hour'],
    ['7 giorni',7,'day'],['7-Tage-Karte',7,'day'],['30-dniowy',30,'day'],['30 päivää',30,'day'],['30 vrk',30,'day'],['30 de zile',30,'day'],['5ήμερο',5,'day'],['3 dana',3,'day'],['30 дней',30,'day'],['3 суток',3,'day'],['7 dagar',7,'day'],['3 døgn',3,'day'],['30 napos bérlet',30,'day'],['30 dies',30,'day'],['1 día',1,'day'],['30denní',30,'day'],['30-dňový lístok',30,'day'],['3 dienų',3,'day'],['1 semaine',7,'day'],['7 dagen',1,'week'],['1 savaitė',1,'week'],['1 mois',1,'month'],['12 mesi',12,'month'],['1 Monat',1,'month']])
    assert.equal(has(t,n,undefined,unit),true,`${n} ${unit} in “${t}”`);
});
test('it doesn’t take another number for how long a ticket lasts',()=>{
  for(const[t,n,unit]of[['190 minutes',90,'minute'],['costs 90 €',90,'minute'],['1.90 min',90,'minute'],['90 minibuses',90,'minute'],['24 hotels',24,'hour'],['24 horses',24,'hour'],['10 times',10,'hour'],['1h30',1,'hour'],['1 hour 30 minutes',1,'hour'],['30 December',30,'day'],['1 January',1,'day'],['7 diesel buses',7,'day'],['24 hours',1,'day'],['1 day',24,'hour'],['30 days',1,'month'],['1 daughter',1,'day'],['up to 60 minutes before departure',60,'minute'],['at least 2 hours prior',2,'hour'],['line 100 minimum',100,'minute'],['',90,'minute']])
    assert.equal(has(t,n,undefined,unit),false,`${n} ${unit} in “${t}”`);
});

// a tiny database: one city, one page with two prices and one page with a planned increase
const DATA={cities:[{id:'rome',name:'Rome',checked:'2027-01-01',items:[{id:'bit',name:'BIT',price:1.5,url:'https://a.it/1'},{id:'r24',name:'Roma 24h',price:8.5,url:'https://a.it/1'},{id:'month',name:'Monthly pass',price:[35,'2027-01-10',40],url:'https://a.it/2'},{id:'taxi',name:'Taxi',price:55,about:1,url:'https://a.it/2'}]}]};
const whole=x=>typeof x==='string'?{text:x,whole:true}:x;
const NEW={prices:{},rules:{},pages:{}}, names=l=>l.map(x=>x.name);
const on=(data,state,today,pages)=>compare(data,state,new Map(Object.entries(pages).map(([u,x])=>[u,whole(x)])),today);
const day=(state,today,one,two='Pass 35 €')=>on(DATA,state,today,{'https://a.it/1':one,'https://a.it/2':two});
const followed=(r,what='prices')=>Object.keys(r.state[what]).filter(k=>r.state[what][k].labels), why=(r,k)=>r.state.prices['rome/'+k]?.why;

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
  assert.throws(()=>on(many,s,'2027-01-03',page(4)),/8 out of 12/);
  const long=structuredClone(many);for(const x of long.cities[0].items)x.note=`${x.price-.25} days.`;
  const texts=n=>({'https://a.it/1':Array.from({length:12},(_,i)=>`Ticket ${'abcdefghilmn'[i].repeat(4)} €${i+1}.25 ${i<n?`for ${i+1} days`:''}`).join(' ')}), both=on(long,NEW,'2027-01-02',texts(12)).state;
  assert.equal(Object.keys(both.rules).length,12);assert.throws(()=>on(long,both,'2027-01-03',{'https://a.it/1':'Nothing'}),/24 out of 24/,'the rules count too');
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
const passes=(x,pages,other)=>{let s=NEW, r;pages.forEach((p,i)=>{r=on(one(x,other),s,`2027-01-0${i+1}`,p);s=r.state});return r};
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

// ---------------------------------------------------------------- the new price, to be accepted or rejected
const APP='https://a.it/app', at=(...texts)=>texts.map(t=>({[APP]:t}));
const read=(x,was,now,cur)=>passes(x,at(was,now,now),cur&&{cur}).changed.map(c=>c.now);
test('when a price changes it reads the new one, after the same words as before',()=>{
  for(const[price,was,now,next,cur]of[[1.5,'Single ticket €1.50. Day €8.50','Single ticket €1.60. Day €9',1.6],[1.5,'Biglietto singolo 1,50 €','Biglietto singolo 1,7 €',1.7],[1.5,'Single ticket €1.50','Single ticket €2',2],[10,'Day ticket €10','Day ticket €10.50',10.5],[10,'Tageskarte 10,00','Tageskarte 11,00',11],
    [46,'Enkeltbillett voksen 46 kr','Enkeltbillett voksen 48 kr',48,'NOK'],[44,'Enkelbiljett 44:-','Enkelbiljett 45:-',45,'SEK'],[2750,'Napijegy 2 750 Ft Tovább','Napijegy 2 950 Ft Tovább',2950,'HUF'],[2750,'Napijegy 2.750 HUF','Napijegy 3.000 HUF',3000,'HUF'],[950,'Vonaljegy 950 Ft','Vonaljegy 1 050 Ft',1050,'HUF'],
    [82,'Zones 1-2 82.00 136.00','Zones 1-2 84.00 139.00',84,'CHF'],[1.5,'30 minutes: 1,00 € 90 minutes: 1,50 €','30 minutes: 1,50 € 90 minutes: 2,00 €',2]])
    assert.deepEqual(read({price},was,now,cur),[next],now);
  assert.deepEqual(read({price:1.5},'Single ticket €1.50. Night bus €1.50','Single ticket €1.60. Night bus €1.60'),[1.6],'both places say the same');
  assert.deepEqual(read({price:[35,'2027-01-20',40]},'Monthly pass 35 €','Monthly pass 42 €'),[42],'an increase that had been announced turns out to be another one');
  assert.deepEqual(read({price:1.5,watch:'https://a.it/app',about:1},'Bus to the airport €1.50','Bus to the airport €1.60'),[1.6]);
});
test('when it isn’t sure of the new price it says nothing: a person has to look',()=>{
  for(const[now,why]of[['New fares: adults €1.60','the words before it have gone'],['Single ticket free','there’s no amount'],['Single ticket 100 minutes','it isn’t a price'],['Single ticket 1.6.2027','it’s a day'],['Single ticket €3','twice as much is probably something else'],['Single ticket €0.75','half as well'],['Single ticket €1.60. For groups: Single ticket €1.40','two prices for the same words']])
    assert.deepEqual(read({price:1.5},'Single ticket €1.50',now),[undefined],why);
  for(const now of['Single ticket 1.6.2027','Single ticket 2 zones','Single ticket 1.55.10'])assert.deepEqual(read({price:1.5},'Single ticket 1.50 €',now),[undefined],`${now}: it isn’t an amount of money`);
  assert.deepEqual(read({price:8.5},'Day €8.50 – Tag 8,50 €','Day €9 – Tag 9,50 €'),[undefined],'one place says €9 and the other €9.50');
  assert.deepEqual(read({price:2.12,about:1,watch:{text:['Base € 1,21']}},'Base € 1,21','Base € 1,25'),[undefined],'the price is worked out from others');
});
test('it keeps the new price until it reads another one, or the old one comes back',()=>{
  const x={price:1.5}, first=at('Single ticket €1.50','Single ticket €1.60','Single ticket €1.60'), after=(...pages)=>passes(x,[...first,...pages]).changed.map(c=>c.now);
  assert.equal(passes(x,first).state.prices['rome/x'].now,1.6,'it’s in the memory: that’s where the reply takes it from');
  assert.deepEqual(after({[APP]:{why:'unreachable'}}),[1.6]);assert.deepEqual(after(...at('We are updating this page')),[1.6]);
  assert.deepEqual(after(...at('Single ticket €1.70')),[1.7]);assert.deepEqual(after(...at('Single ticket €1.50')),[]);
  const s=passes(x,first).state;assert.deepEqual(on(one({price:1.8}),on(one({price:1.8}),s,'2027-01-04',at('New page')[0]).state,'2027-01-05',at('New page')[0]).changed.map(c=>c.now),[undefined],'somebody has corrected the price: what was read before no longer counts');
});

// ---------------------------------------------------------------- the rules: a program can follow the times and the amounts in them
const rules=r=>r.rules.map(x=>`${x.name}, ${x.says}, ${x.since}`);
test('the times and the amounts written in a rule are followed like the prices',()=>{
  const x={price:1.5,name:'BIT',note:'100 minutes from first validation. On board it costs €3.'};
  const first=passes(x,at('BIT € 1,50 valido 100 minuti'));
  assert.deepEqual(followed(first,'rules'),['rome/x/100 minutes'],'€3 isn’t on the page: a person has to look');
  const r=passes(x,at('BIT € 1,50 valido 100 minuti','BIT € 1,50 valido 75 minuti','BIT € 1,50 valido 75 minuti'));
  assert.deepEqual(rules(r),['BIT, 100 minutes, 2027-01-02']);assert.deepEqual(r.changed,[],'the price is still there');assert.equal(r.rules[0].url,APP);
  assert.deepEqual(rules(passes(x,at('BIT € 1,50 valido 100 minuti','BIT € 1,50 valido 75 minuti','BIT € 1,50 valido 100 minuti'))),[],'only for a day');
  assert.deepEqual(rules(passes(x,at('BIT € 1,50 a bordo € 3','BIT € 1,50 a bordo € 4','BIT € 1,50 a bordo € 4'))),['BIT, €3, 2027-01-02']);
  assert.deepEqual(rules(passes(x,at('Singolo valido 100 minuti. Notturno 100 minuti','Singolo valido 75 minuti. Notturno 100 minuti','Singolo valido 75 minuti. Notturno 100 minuti'))),['BIT, 100 minutes, 2027-01-02'],'the same number for another ticket doesn’t count');
});
test('it remembers the parts of a rule it has looked for and hasn’t found: the list says so to whoever has to check them',()=>{
  const x={price:1.5,note:'100 minutes, transfers included.'}, r=passes(x,at('X €1.50','X €1.50 valid 100 minutes','X €1.50 valid 100 minutes'));
  assert.deepEqual(r.state.rules['rome/x/transfers'],{why:'absent'});assert.deepEqual(r.state.rules['rome/x/100 minutes'].labels,['€#.# valid '],'found the day after');
  assert.deepEqual(rules(r),[]);assert.deepEqual(passes(x,[{}]).state.rules['rome/x/100 minutes'],{why:'absent'},'not even when the page didn’t open: the list has the reason in the memory of the page');
});
test('a rule can be on the page the app opens while the price is on another one',()=>{
  const x={price:1.5,note:'100 minutes.',watch:'https://b.it/fares'}, day=rule=>({[APP]:`Valid for ${rule} minutes`,'https://b.it/fares':'Single €1.50'});
  assert.deepEqual(rules(passes(x,[day(100),day(75),day(75)])),['X, 100 minutes, 2027-01-02']);
  assert.equal(passes(x,[{...day(100),[APP]:'Welcome','https://b.it/fares':'Single €1.50, 100 minutes'}]).state.rules['rome/x/100 minutes'].url,'https://b.it/fares');
  const link=passes({price:1.5,note:'100 minutes.',watch:{link:'PDF'}},[{[APP+' → PDF']:'€1.50 100 minutes'},{[APP+' → PDF']:'€1.50 75 minutes'},{[APP+' → PDF']:'€1.50 75 minutes'}]);
  assert.equal(link.rules[0].url,APP,'the notice opens the page with that link');
});
test('what the page says about transfers next to the ticket is followed too',()=>{
  const x={price:1.5,name:'BIT',note:'100 minutes, transfers included.'}, page='Fares 2027. BIT € 1,50. Valid 100 minutes on all lines, with free transfers. Roma 24h € 8,50.', key='rome/x/transfers', other=page.replace('with free transfers','no transfers');
  assert.deepEqual(passes(x,at(page)).state.rules[key],{url:APP,labels:['Valid # minutes on all lines, with free transfers']});
  assert.deepEqual(rules(passes(x,at(page,...Array(2).fill(page.replace('Fares 2027','News. Fares 2028').replace('8,50','9'))))),[],'the same sentence, on a page that has changed around it');
  const r=passes(x,at(page,other,other));
  assert.deepEqual(rules(r),['BIT, transfers, 2027-01-02']);assert.equal(r.rules[0].was,'Valid # minutes on all lines, with free transfers');
  assert.deepEqual(rules(passes(x,at(page,other,page))),[],'only for a day');
  const next=(change,extra)=>compare(one({...x,...change},extra),r.state,new Map([[APP,whole(other)]]),'2027-01-04');
  for(const after of[next({},{checked:'2027-01-04'}),next({note:'100 minutes, no transfers.'})]){assert.deepEqual(after.rules,[]);assert.deepEqual(after.state.rules[key].labels,['Valid # minutes on all lines, no transfers'],'somebody has looked at it: from now on this is the right sentence')}
});
test('a sentence about transfers counts only next to the ticket, by its price or how long it lasts',()=>{
  const x={price:1.5,note:'Transfers included, airport not included.'}, far=' and more'.repeat(40);
  const found=text=>followed(passes(x,at(text)),'rules');
  assert.deepEqual(found('X €1.50, transfers included. Not valid to the airport.'),['rome/x/transfers'],'the airport is for a person');
  assert.deepEqual(found(`X €1.50${far} transfers`),[]);assert.deepEqual(found('Transfers included'),[],'the ticket isn’t there');
  assert.equal(saying('Airport bus €6. Single €1.50 with transfers! Night bus with transfers',[24]),'Single €#.# with transfers','the closest one');
  assert.equal(saying('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen transfers',[80]).split(' ')[0],'five','whole words only');
});
test('what counts as one ride is looked for on the pages of all the tickets it’s about, and followed once',()=>{
  const city={id:'rome',name:'Rome',checked:'2027-01-01',ride:'One ride: up to 90 minutes, transfers included.',items:[{id:'day',name:'Day pass',price:8,url:'https://a.it/day'},{id:'s',name:'Single',rides:1,price:2,url:'https://a.it/s'},{id:'ten',name:'10-trip ticket',rides:10,price:15,url:'https://a.it/ten'}]}, data={cities:[city]};
  const page=text=>({'https://a.it/day':'Day pass €8, 90 minutes, no transfers','https://a.it/s':'Single €2','https://a.it/ten':text}), good='Ten trips €15. Each is good for 90 minutes and includes transfers';
  const first=on(data,NEW,'2027-01-01',page(good));
  assert.deepEqual(Object.keys(first.state.rules),['rome/one.ride/90 minutes','rome/one.ride/transfers']);assert.equal(first.state.rules['rome/one.ride/90 minutes'].url,'https://a.it/ten','not the page of the day pass: that one isn’t counted in rides');
  const enough=toRead(data,'2027-01-02',first.state).get('https://a.it/ten').get('');assert.equal(enough(good),true);assert.equal(enough('Ten trips €15'),false);
  const bad=page('Ten trips €15. Each is good for 60 minutes and includes transfers'), second=on(data,first.state,'2027-01-02',bad), third=on(data,second.state,'2027-01-03',bad);
  assert.deepEqual(third.rules.map(x=>[x.name,x.says,x.url]),[['one ride','90 minutes','https://a.it/ten']]);
});
test('on a page only the prices of its own tickets lead to a sentence about transfers: another price can belong to a ticket the app doesn’t have',()=>{
  const data={cities:[{id:'madrid',name:'Madrid',checked:'2027-01-01',ride:'One ride: a metro trip with all its changes.',items:[{id:'s',name:'Single',rides:1,price:1.5,url:'https://a.it/s'},{id:'ten',name:'10-trip ticket',rides:10,price:7.3,url:'https://a.it/ten'}]}]};
  const other='The first trip costs €1.50, and when you change bus with the app you pay €0.30 more.', found=ten=>Object.values(on(data,NEW,'2027-01-01',{'https://a.it/s':'Single €1.50','https://a.it/ten':ten}).state.rules).flatMap(r=>r.url??[]);
  assert.deepEqual(found(`Ten trips €7.30. ${'Where to buy it. '.repeat(20)}${other}`),[]);
  assert.deepEqual(found(`Ten trips €7.30. You can change trains as you like. ${other}`),['https://a.it/ten']);
});
test('it remembers which pages it couldn’t read, and why: the list says so to whoever has to check them',()=>{
  const x={price:1.5,note:'100 minutes.',watch:'https://b.it/fares'}, day=(state,today,app)=>compare(one(x),state,new Map([[APP,app],['https://b.it/fares',whole('Single €1.50')]]),today).state;
  for(const why of['refused','forbidden','unreachable'])assert.deepEqual(day(NEW,'2027-01-01',{why}).pages,{[APP]:{why}});
  assert.deepEqual(day(NEW,'2027-01-01',{text:'Wait'}).pages,{[APP]:{why:'refused'}},'only a part of it');assert.deepEqual(day(NEW,'2027-01-01',whole('Hello')).pages,{});
  const gone=day(NEW,'2027-01-01',{gone:true});assert.deepEqual(gone.pages,{[APP]:{since:'2027-01-01',why:'gone'}});
  assert.deepEqual(day(gone,'2027-01-02',{gone:true}).pages,{[APP]:{since:'2027-01-01',sure:1,why:'gone'}});
  assert.deepEqual(day(gone,'2027-01-02',{why:'unreachable'}).pages,{[APP]:{since:'2027-01-01',why:'unreachable'}},'it may still be gone');
  assert.deepEqual(day(day(NEW,'2027-01-01',{why:'refused'}),'2027-01-02',whole('Hello')).pages,{},'it opens again');
});
test('it recognises transfers in the languages of the 52 cities',()=>{
  for(const t of['with free transfers','you can change bus as often as you like','mit beliebigem Umsteigen','avec correspondance','un solo cambio','trasbordi inclusi','transbordos incluidos','met overstappen','med omstigning','byten ingår','overgang inkludert','vaihto-oikeus','ümberistumine lubatud','ar pārsēšanos','su persėdimais','z przesiadkami','s přestupy','s prestupmi','átszállás nélkül','s prestopanjem','uz presjedanje','uz presedanje','са преседањем','cu schimbare','с прекачване','со прекачување','me ndërrim','με μετεπιβίβαση','дозволяє пересідати','с пересадками','з перасадкамі','með skiptimiða'])assert.ok(saying('90 '+t,[0]),t);
  for(const t of['prices are subject to change','transferable','exchange rate'])assert.equal(saying('90 '+t,[0]),undefined,t);
});
test('before saying that a rule is no longer there it opens the page in the browser, as it does for the prices',()=>{
  const enough=state=>toRead(one({price:1.5,note:'100 minutes.'}),'2027-01-01',state).get(APP).get('');
  assert.equal(enough(NEW)('X €1.50'),true,'never found so far: no need to open the page twice');
  const known={...NEW,rules:{'rome/x/100 minutes':{url:APP,labels:[]}}};
  assert.equal(enough(known)('X €1.50'),false);assert.equal(enough(known)('X €1.50, 100 minutes'),true);
  const said=toRead(one({price:1.5,note:'Transfers included.'}),'2027-01-01',{...NEW,rules:{'rome/x/transfers':{url:APP,labels:['with # transfers']}}}).get(APP).get('');
  assert.equal(said('X €1.50, no transfers'),false);assert.equal(said('X €1.50, with 2 transfers'),true);
  const away=toRead(one({price:1.5,note:'100 minutes.',watch:'https://b.it/fares'}),'2027-01-01',known);
  assert.equal(away.get(APP).get('')('Welcome'),false,'where it was found, even if the price is on another page');assert.equal(away.get('https://b.it/fares').get('')('€1.50'),true);
});
test('if a person has looked at a rule since it went missing and has left it, they’re right',()=>{
  const x={price:1.5,note:'100 minutes.'}, r=passes(x,at('€1.50, 100 minutes','€1.50, 75 minutes','€1.50, 75 minutes'));
  const after=compare(one(x,{checked:'2027-01-04'}),r.state,new Map([[APP,whole('€1.50, 75 minutes')]]),'2027-01-04');
  assert.deepEqual(after.rules,[]);assert.deepEqual(after.state.rules,{'rome/x/100 minutes':{why:'absent'}});
  const corrected=compare(one({...x,note:'75 minutes.'}),r.state,new Map([[APP,whole('€1.50, 75 minutes')]]),'2027-01-04');
  assert.deepEqual(corrected.rules,[]);assert.deepEqual(Object.keys(corrected.state.rules),['rome/x/75 minutes']);
});
test('a day written in a rule that has passed: the rule has to be written again',()=>{
  const city={id:'madrid',name:'Madrid',where:'On board until 31 March 2027. The tram is closed until October 2027.',items:[{id:'s',name:'Single',price:2,note:'Until 31 December 2026 it costs €1.50. New since 1 May 2026.',url:APP}]};
  const past=(today,checked='2026-12-23')=>compare({cities:[{...city,checked}]},NEW,new Map,today).past;
  assert.deepEqual(past('2026-12-31'),[],'the last day is still good');
  assert.deepEqual(past('2027-01-01'),[{id:'madrid',city:'Madrid',names:['Single (31 December 2026)']}]);
  assert.deepEqual(past('2027-01-02','2027-01-01'),[],'somebody has looked at it since');
  assert.deepEqual(past('2027-04-01','2027-01-01')[0].names,['where to buy (31 March 2027)']);
  assert.deepEqual(compare({cities:[{...city,doubt:'The 2027 fares arrive on 17 January 2027.',checked:'2027-01-01'}]},NEW,new Map,'2027-01-18').past[0].names,['worth checking (17 January 2027)'],'the same words as in the app');
  assert.deepEqual(past('2027-10-31','2027-04-01'),[]);assert.deepEqual(past('2027-11-01','2027-04-01')[0].names,['where to buy (October 2027)']);
});
test('the memory says which day the check was',()=>{
  assert.equal(day(NEW,'2027-01-02','BIT €1.50').state.checked,'2027-01-02');
});

// ---------------------------------------------------------------- the notice
test('the notice says the city, the ticket, the price in the app and where to look',()=>{
  const t=notice({changed:[{id:'rome',city:'Rome',name:'BIT',amount:'€1.50',url:'https://a.it/1',since:'2027-01-03'}],gone:[{url:'https://a.it/2',since:'2027-01-02',id:'rome',city:'Rome'}],byHand:[{id:'san-marino',city:'San Marino',names:['Single','Pass']}],rules:[],past:[]},'who/prices');
  assert.match(t,/Rome.*BIT.*€1\.50.*\[open\]\(https:\/\/a\.it\/1\).*\[edit\]\(https:\/\/github\.com\/who\/prices\/edit\/main\/cities\/rome\.json\)/);
  assert.match(t,/https:\/\/a\.it\/2/);
  const other=notice({...EMPTY,rules:[{id:'rome',city:'Rome',name:'BIT',says:'100 minutes',url:'https://a.it/1',since:'2027-01-03'}],past:[{id:'madrid',city:'Madrid',names:['Single (31 December 2026)']}]},'who/prices');
  assert.match(other,/rules.*\n\n- \*\*Rome\*\*, BIT: 100 minutes in the app · \[open\]\(https:\/\/a\.it\/1\) · \[edit\]/);
  assert.match(notice({...EMPTY,rules:[{...LINE,says:'transfers',was:'Valid # minutes with *free* transfers, ask @atm or <b>'}]},'who/prices'),/- \*\*Rome\*\*, BIT: the page no longer says “Valid … minutes with …free… transfers, ask …atm or …b…” · \[open\]/,'nothing in the words of a page can call somebody or become a link');
  assert.match(other,/passed.*\n\n- \*\*Madrid\*\*, Single \(31 December 2026\) · \[prices\].*#madrid\) · \[edit\]/);assert.doesNotMatch(other,/no longer exist/);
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
const LINE={id:'rome',city:'Rome',name:'BIT',amount:'€1.50',url:'https://a.it/1',since:'2027-01-03'}, EMPTY={changed:[],rules:[],past:[],gone:[],byHand:[]}, ONE={...EMPTY,changed:[LINE]}, TWO={...EMPTY,changed:[LINE,{...LINE,name:'Roma 24h'}]};
test('it writes only once for each price, and closes the notice when everything is fine',()=>{
  const open=[{number:3,title:'Something else',body:''},{number:7,title:'Prices to check',body:notice(ONE,'who/prices').replaceAll('\n','\r\n')}];
  assert.deepEqual(withNotice([],EMPTY),[]);
  const created=withNotice([],ONE).join();assert.match(created,/^issue create --title Prices to check --body .*BIT.*@who$/s,'naming the owner makes GitHub send them the whole text');
  assert.doesNotMatch(created,/--assignee/,'the email about an assignment only says “Assigned”');
  assert.deepEqual(withNotice(open,ONE),[],'nothing new');
  const two=withNotice(open,TWO);
  assert.match(two[0],/^issue edit 7 .*BIT.*Roma 24h/s);assert.match(two[1],/^issue comment 7 .*Roma 24h/s);assert.doesNotMatch(two[1],/BIT/);assert.equal(two.length,2);
  const fewer=withNotice([{...open[1],body:notice(TWO,'who/prices')}],ONE);
  assert.match(fewer.join(),/^issue edit 7 /);assert.equal(fewer.length,1,'one has been corrected: no need to say it');
  assert.match(withNotice(open,EMPTY).join(),/^issue close 7 /);
});
test('the prices with a new one to accept or reject aren’t in this notice: they have their own email',()=>{
  const read={...LINE,name:'Roma 24h',now:9};
  assert.deepEqual(withNotice([],{...EMPTY,changed:[read]}),[]);
  const t=notice({...EMPTY,changed:[LINE,read]},'who/prices');assert.match(t,/BIT/);assert.doesNotMatch(t,/Roma 24h/);assert.match(t,/can’t read the new ones/);
});

// ---------------------------------------------------------------- the whole program, a few days in a row
test('from the first day to the notice on GitHub',{skip:absent('google-chrome')},async t=>{
  const bit=price=>`${LONG}BIT €${price}, valid 100 minutes`, pages={'/t/bit':bit('1.50')}, s=await website(t,pages), here=mkdtempSync(join(tmpdir(),'watch-'));t.after(()=>rmSync(here,{recursive:true}));
  writeFileSync(join(here,'data.json'),JSON.stringify({cities:[{id:'rome',name:'Rome',checked:'2027-01-01',items:[{id:'bit',name:'BIT',price:1.5,note:'100 minutes, €3 on board.',url:s.home+'/t/bit'}]}]}));
  writeFileSync(join(here,'gh'),'#!/bin/sh\necho "$@" >> gh.txt\n[ "$2" = list ] && cat open.json\nexit 0\n');chmodSync(join(here,'gh'),0o755);
  const open=l=>writeFileSync(join(here,'open.json'),JSON.stringify(l));open([]);
  const pass=day=>promisify(execFile)(process.execPath,[join(import.meta.dirname,'watch.mjs')],{cwd:here,env:{...process.env,PATH:here+':'+process.env.PATH,NOW:day+'T05:00:00Z',PAUSE:0,GITHUB_REPOSITORY:'who/prices'}});
  const state=()=>JSON.parse(readFileSync(join(here,'state.json'),'utf8')).prices['rome/bit'], gh=()=>readFileSync(join(here,'gh.txt'),'utf8');
  assert.match((await pass('2027-01-02')).stdout,/1 page out of 1 read, 1 price out of 1 followed, 1 part of the rules out of 2\./);assert.ok(state().labels);
  pages['/t/bit']=`${LONG}New fares: adults €2.00, valid 100 minutes`;await pass('2027-01-03');assert.equal(state().since,'2027-01-03');assert.doesNotMatch(gh(),/create/);
  await pass('2027-01-04');assert.match(gh(),/issue create .*Rome.*BIT.*€1\.50/s);
  open([{number:7,title:'Prices to check',body:'- x'}]);pages['/t/bit']=bit('2.00');await pass('2027-01-05');assert.equal(state().now,2);assert.match(gh(),/issue close 7/,'now that it can read the new price, ask.mjs writes about it');
  writeFileSync(join(here,'rejected.json'),'{"rome/bit":"2027-01-05"}');await pass('2027-01-06');assert.deepEqual(state(),{why:'absent'},'somebody has rejected it: it isn’t asked again');
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(here,'state.json'),'utf8'))).sort(),['checked','pages','prices','rules'],'the rejected prices stay in their own file');
  pages['/t/bit']=bit('1.50');await pass('2027-01-07');assert.ok(state().labels,'the old price is back: it follows it again');
  // if no page can be read, silence would look like “all fine”
  const before=readFileSync(join(here,'state.json'),'utf8');pages['/t/bit']={status:503};
  await assert.rejects(pass('2027-01-08'),e=>/^::error .*only 0 pages out of 1/m.test(e.stdout));assert.equal(readFileSync(join(here,'state.json'),'utf8'),before);
});
