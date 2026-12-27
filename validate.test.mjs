import {test} from 'node:test';
import assert from 'node:assert/strict';
import {numbersIn,prices,ride,validate} from './validate.mjs';

const ROME={name:'Rome',country:'Italy',alias:'Roma',checked:'2026-12-23',where:'At ticket machines.',items:[
  {id:'bit',kind:'ticket',name:'BIT',price:1.5,rides:1,note:'100 minutes.',url:'https://www.atac.roma.it/bit'},
  {id:'r24',kind:'day',name:'Roma 24h',price:8.5,span:1,note:'24 hours.',url:'https://www.atac.roma.it/24'}]};
const RATES='{"date":"2026-12-23","values":{"GBP":0.8367}}';
const NOW='2026-12-25T22:30:00.000Z';
// the database with one city, changed by the test
const edited=(change=()=>{},other={})=>{const c=structuredClone(ROME);change(c);return validate({cities:{'rome.json':JSON.stringify(c,null,2)},rates:RATES,updated:NOW,...other})};
const written=(text,other)=>validate({cities:{'rome.json':text},rates:RATES,updated:NOW,...other});
const refused=(r,...parts)=>{assert.equal(r.data,null,'no data must come out');const t=r.errors.map(e=>`${e.file}:${e.line??''} ${e.text}`).join('\n');for(const p of parts)assert.match(t,p)};

test('a correct city passes and takes its id from the file name',()=>{
  const{errors,data}=edited();
  assert.deepEqual(errors,[]);
  assert.deepEqual(data,{format:1,updated:NOW,rates:{date:'2026-12-23',values:{GBP:.8367}},cities:[{id:'rome',...ROME}]});
});
test('cities come out in English alphabetical order, accents included',()=>{
  const c=(name,country)=>JSON.stringify({...ROME,name,country});
  const{data}=validate({cities:{'zurich.json':c('Zurich','Switzerland'),'copenhagen.json':c('Copenhagen','Denmark'),'chisinau.json':c('Chișinău','Moldova'),'athens.json':c('Athens','Greece'),'andorra-la-vella.json':c('Andorra la Vella','Andorra')},rates:RATES,updated:NOW});
  assert.deepEqual(data.cities.map(x=>x.id),['andorra-la-vella','athens','chisinau','copenhagen','zurich']);
});
test('a forgotten comma is pointed out with its line',()=>{
  refused(written(JSON.stringify(ROME,null,2).replace('"country": "Italy",','"country": "Italy"')),/cities\/rome\.json:4 .*comma/);
});
test('a file cut short is explained',()=>{
  refused(written(JSON.stringify(ROME,null,2).slice(0,-3)),/cities\/rome\.json:.*bracket/);
});
test('a price written with a comma: it says to use the dot',()=>{
  refused(written(JSON.stringify(ROME,null,2).replace('"price": 1.5','"price": 1,50')),/cities\/rome\.json:12 .*dot.*1\.50/);
});
test('a misspelled field is named',()=>{
  refused(edited(c=>{c.items[0].prise=2}),/BIT.*prise/);
});
test('a missing field is named',()=>{
  refused(edited(c=>{delete c.items[0].price}),/BIT.*"price" is missing/);
  refused(edited(c=>{delete c.checked}),/"checked" is missing/);
});
test('a price in quotes or below zero doesn’t pass',()=>{
  refused(edited(c=>{c.items[0].price='1.5'}),/BIT.*price.*number/);
  refused(edited(c=>{c.items[0].price=-1}),/BIT.*price/);
});
test('a price with more than two decimals doesn’t pass',()=>{
  refused(edited(c=>{c.items[0].price=1.505}),/BIT.*price.*decimals/);
});
test('an increase that has already been decided passes: today’s price, the day, the new price',()=>{
  const{errors,data}=edited(c=>{c.items[0].price=[1.5,'2027-07-01',2]});
  assert.deepEqual(errors,[]);assert.deepEqual(data.cities[0].items[0].price,[1.5,'2027-07-01',2]);
});
test('an increase on a day that doesn’t exist, or with its parts mixed up, doesn’t pass',()=>{
  refused(edited(c=>{c.items[0].price=[1.5,'2027-02-30',2]}),/BIT.*price.*day/);
  refused(edited(c=>{c.items[0].price=['2027-07-01',1.5,2]}),/BIT.*price/);
  refused(edited(c=>{c.items[0].price=[1.5,2]}),/BIT.*price/);
});
test('a link that doesn’t lead to a website doesn’t pass',()=>{
  refused(edited(c=>{c.items[0].url='www.atac.roma.it'}),/BIT.*url.*https/);
  refused(edited(c=>{c.items[0].url='javascript:alert(1)'}),/BIT.*url/);
  refused(edited(c=>{c.more=['Another app?','javascript:alert(1)','Open']}),/more/);
});
test('a text with signs that would break the page doesn’t pass',()=>{
  refused(edited(c=>{c.items[0].note='<b>100</b> minutes'}),/BIT.*note/);
  refused(edited(c=>{c.where='Ask for a "BIT"'}),/where/);
});
test('values that aren’t on the list don’t pass',()=>{
  refused(edited(c=>{c.items[0].kind='x'}),/BIT.*"kind".*"ticket" or "day" or "pass"/);
  refused(edited(c=>{c.items[1].span='year'}),/Roma 24h.*span/);
  refused(edited(c=>{c.items[0].rides=1.5}),/BIT.*rides/);
  refused(edited(c=>{c.items[1].personal=2}),/Roma 24h.*personal/);
});
test('two tickets with the same id don’t pass',()=>{
  refused(edited(c=>{c.items[1].id='bit'}),/bit.*twice/);
});
test('without a single ticket, the card or free transport the app wouldn’t know what to recommend',()=>{
  refused(edited(c=>{c.items.shift()}),/single ticket/);
  assert.deepEqual(edited(c=>{c.items.shift();c.tap={price:1.5,note:'Tap your card.',url:'https://www.atac.roma.it/tap'}}).errors,[]);
  assert.deepEqual(edited(c=>{c.items.shift();c.free={note:'Free.',url:'https://www.atac.roma.it/free'}}).errors,[]);
  refused(edited(c=>{c.items.shift();c.free={note:'Free.',url:'https://www.atac.roma.it/free',until:'2027-03-31'}}),/single ticket/);
});
test('a currency without its exchange rate doesn’t pass',()=>{
  assert.deepEqual(edited(c=>{c.cur='GBP'}).errors,[]);
  refused(edited(c=>{c.cur='SEK'}),/SEK.*rates\.json/);
  refused(edited(c=>{c.cur='USD'},{rates:'{"date":"2026-12-23","values":{"USD":1.1}}'}),/USD/);
});
test('the day of the last check can’t be in the future',()=>{
  refused(edited(c=>{c.checked='2027-12-26'}),/checked.*future/);
  assert.deepEqual(edited(c=>{c.checked='2026-12-26'}).errors,[],'in Italy it can already be tomorrow');
});
test('a price that doubles or halves looks like a typing mistake, until you confirm it',()=>{
  const previous=edited().data, dear=c=>{c.items[0].price=15};
  refused(edited(dear,{previous}),/BIT.*1\.5.*15.*confirmed/);
  assert.deepEqual(edited(dear,{previous,confirmed:file=>file==='cities/rome.json'}).errors,[]);
  assert.deepEqual(edited(c=>{c.items[0].price=2},{previous}).errors,[],'a normal increase');
  assert.deepEqual(edited(c=>{c.items[0].price=2},{previous:edited(c=>{c.items[0].price=[1.5,'2027-01-01',2]}).data}).errors,[],'an increase that was already planned');
  refused(edited(c=>{c.items[0].price=[1.5,'2027-07-01',20]},{previous}),/BIT.*20/);
});
test('all the errors come out together, not one at a time',()=>{
  const{errors}=edited(c=>{c.items[0].price='x';c.items[1].url='x'});
  assert.equal(errors.length,2);
});
test('an error in rates.json doesn’t pass',()=>{
  refused(edited(()=>{},{rates:'{"date":"2026-12-23","values":{"GBP":"0.83"}}'}),/rates\.json.*GBP/);
  refused(edited(()=>{},{rates:'{"values":{"GBP":0.83}}'}),/rates\.json.*date/);
});
test('the curly quotes an iPhone types by itself: around a date they are fine, elsewhere they are explained',()=>{
  const text=JSON.stringify(ROME,null,2);
  const r=written(text.replace('"price": 1.5','"price": [1.5, “2027-07-01”, 2]').replace('"2026-12-23"','“2026-12-24”'));
  assert.deepEqual(r.errors,[]);assert.deepEqual(r.data.cities[0].items[0].price,[1.5,'2027-07-01',2]);assert.equal(r.data.cities[0].checked,'2026-12-24');
  refused(written(text.replace('"100 minutes."','“100 minutes.”')),/cities\/rome\.json:14 .*curly quotes/);
  assert.deepEqual(edited(c=>{c.items[0].note='Look for “BIT” on the screen.'}).errors,[],'inside a text they are fine');
});
test('after price there’s only the number',()=>{
  refused(written(JSON.stringify(ROME,null,2).replace('"price": 1.5','"price": 1.5 €')),/cities\/rome\.json:12 .*only the number/);
});
test('a city may have no other names',()=>{
  assert.deepEqual(edited(c=>{c.alias=''}).errors,[]);
});

// ---------------------------------------------------------------- where the daily check looks
test('a price can say which page the daily check reads, which link on it to follow and which words to look for',()=>{
  const ok=watch=>assert.deepEqual(edited(c=>{c.items[0].watch=watch;c.air=[{name:'Ciampino',price:1.5,note:'Bus.',url:'https://a.it/air',go:'Stops',watch}]}).errors,[],JSON.stringify(watch));
  ok('https://a.it/fares');ok({url:'https://a.it/fares'});ok({link:'Price list'});ok({url:'https://a.it/fares',link:'Price list',text:['1,21','0,227'],remind:1});ok({text:['€4 | €3']});
  const no=(watch,...parts)=>refused(edited(c=>{c.items[0].watch=watch}),/BIT.*"watch"/,...parts);
  no('a.it/fares',/https/);no({},/address/);no([],/address/);no({url:'a.it'},/"url".*https/);no({link:''},/"link"/);no({text:'free'},/"text".*list/);no({text:[]},/"text"/);no({text:['€4 | ']},/"text"/);no({words:['free']},/"words"/);no({remind:true},/"remind".*1/);
});
test('the card can have a page for each of its prices',()=>{
  const tap={price:1.5,cap:8.5,note:'Tap.',url:'https://a.it/tap'}, card=watch=>edited(c=>{c.tap={...tap,watch}});
  const pages=watch=>prices(card(watch).data.cities[0]).slice(0,2).map(x=>x.watch);
  assert.deepEqual(pages(undefined),[undefined,undefined]);
  assert.deepEqual(pages('https://a.it/fares'),['https://a.it/fares','https://a.it/fares']);
  assert.deepEqual(pages({cap:{url:'https://a.it/caps',link:'PDF'}}),[undefined,{url:'https://a.it/caps',link:'PDF'}]);
  refused(card({cap:'a.it'}),/tap.*"watch".*https/);refused(card({cap:'https://a.it/caps',day:'https://a.it'}),/"day"/);
});

// ---------------------------------------------------------------- the rules
test('in a rule, a program can recognise how long a ticket lasts and the amounts',()=>{
  const says=t=>numbersIn(t).map(x=>x.says);
  assert.deepEqual(says('100 minutes from first validation. Unlimited buses and trams, metro once only.'),['100 minutes']);
  assert.deepEqual(says('Roma 24h, 90-minute ticket, 1-day pass, 7 days, 1-week pass, 12 months'),['24 hours','90 minutes','1 day','7 days','1 week','12 months']);
  assert.deepEqual(says('24-hour pass. Unlimited travel for 24 hours.'),['24 hours'],'once is enough');
  assert.deepEqual(says('It costs from €1.50 to €2, depending on the stations. From the driver: £5.55, 700 Ft, 39 Kč, 14 lei, 20 kr, 8 KM.'),['€1.50','€2','£5.55','700 Ft','39 Kč','14 lei','20 kr','8 KM']);
  assert.deepEqual(says('Zones 1-4, line 10, 10 trips, under 27, 5 km, 1 November 2026, until 6 am, €0.178 per kilometre, “30+”.'),[]);
  assert.deepEqual(says('To the centre in 12 minutes, or in 7-8 minutes. It’s a 10-minute walk. One calendar month, not 30 days.'),[],'how long a trip takes isn’t the rule of a ticket');
  assert.deepEqual(numbersIn('With all routes it costs 1,600 den.'),[{says:'1,600 den',n:1600}]);
  assert.deepEqual(numbersIn('90-minute ticket'),[{says:'90 minutes',n:90,unit:'minute'}]);
});
test('every price has its rule with it, and what counts as one ride is a rule by itself',()=>{
  const{data}=edited(c=>{c.ride='One ride: up to 100 minutes, transfers included.';c.tap={price:1.5,cap:8.5,note:'Every time you change too.',url:'https://a.it/tap'};c.air=[{name:'Ciampino',price:1.5,note:'From the driver it costs €2.',url:'https://a.it/air',go:'Stops'}]});
  const all=prices(data.cities[0]).map(x=>[x.key,x.rule,x.points.map(p=>p.key)]);
  assert.deepEqual(all,[['tap.price','Every time you change too.',['tap.price/transfers']],['tap.cap',undefined,[]],['bit','100 minutes.',['bit/100 minutes']],['r24','24 hours.',['r24/24 hours']],['air.Ciampino','From the driver it costs €2.',['air.Ciampino/€2']]]);
  assert.deepEqual(ride(data.cities[0]).points.map(p=>p.key),['one.ride/100 minutes','one.ride/transfers']);assert.deepEqual(prices(data.cities[0]).filter(x=>x.ride).map(x=>x.key),['tap.price','bit'],'the tickets it’s about');
  assert.deepEqual(ride({}).points,[]);
});
test('it also knows when a rule is about transfers, the airport or who can use the ticket',()=>{
  const all=(note,where='items')=>prices({name:'Rome',items:[],[where]:[{id:'x',name:'X',price:1,note,url:'https://a.it/x'}]})[0].points, points=(...a)=>all(...a).map(p=>p.says);
  assert.deepEqual(points('Transfers included, 90 minutes.'),['90 minutes','transfers']);assert.deepEqual(points('Straight from the centre, no changes.'),['transfers']);assert.deepEqual(points('One vehicle, no transfers.'),['transfers']);
  assert.deepEqual(points('One month from any day you like, transferable.'),['who can use it'],'lending a ticket isn’t a transfer');
  assert.deepEqual(all('24 hours, transfers included, airport not included. One card per person.').map(p=>[p.says,!!p.hand]),[['24 hours',false],['transfers',false],['airport',true],['who can use it',true]],'only a person can check the last two');
  for(const t of['Several people can share it.','Up to 5 adults together.','You need the personal photo card.','You need the transport card.','Issued in your name.','In the app you need to register.','You need an ID document.','Under 27s pay less.'])assert.deepEqual(points(t),['who can use it'],t);
  assert.deepEqual(points('Only in the app. With a contactless card it kicks in by itself.'),[]);
  assert.deepEqual(points('To the airport, change at St. Marx.','air'),[],'how to get to the airport isn’t the rule of a ticket');
});
test('the app counts with "rides" and "span": they have to say the same as the name of the ticket',()=>{
  refused(edited(c=>{c.items[1].name='Roma 48h'}),/Roma 48h.*48 hours.*"span" is 1/);
  refused(edited(c=>{c.items[1].name='7-day pass'}),/7 days.*"span" is 1/);
  refused(edited(c=>{Object.assign(c.items[1],{name:'12-trip ticket',rides:10});delete c.items[1].span}),/12-trip ticket.*12 rides.*"rides" is 10/);
  for(const[name,span]of[['1-week pass',7],['1-month pass',30],['72-hour pass',3],['Monthly pass','month'],['4-ride day pass',1]])assert.deepEqual(edited(c=>{Object.assign(c.items[1],{name,span})}).errors,[],name);
  assert.deepEqual(edited(c=>{Object.assign(c.items[1],{name:'First class, 2 hours'});delete c.items[1].span}).errors,[],'a ticket the app doesn’t count with');
});
