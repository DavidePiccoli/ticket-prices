import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ASK,ask,marked,offers,question,rowsIn} from './ask.mjs';

const rome={id:'rome',name:'Rome',checked:'2027-01-01',items:[{id:'bit',name:'BIT',price:1.5,url:'https://a.it/bit'}]};
const MISSING={labels:['BIT '],since:'2027-01-03',was:'1.5',sure:1,now:1.6}, BIT='**Rome**, BIT: €1.50 → **€1.60** · [official page](https://a.it/bit)';
const rows=(m={},c={},other={})=>offers({cities:[{...rome,...c}]},{prices:{'rome/bit':{...MISSING,...m}},...other}).map(x=>x.row);
const ticket=x=>({items:[{...rome.items[0],...x}]});

test('a new price is proposed with its city, its ticket, the price in the app and the official page',()=>{
  assert.deepEqual(rows(),[BIT]);
  assert.deepEqual(rows({now:2100,was:'1950'},{cur:'HUF',...ticket({price:1950})}),['**Rome**, BIT: HUF 1,950 → **HUF 2,100** · [official page](https://a.it/bit)']);
  assert.deepEqual(rows({now:1.7,was:'[1.5,"2027-01-01",1.6]'},ticket({price:[1.5,'2027-01-01',1.6]})),['**Rome**, BIT: €1.50, from 1 January 2027 €1.60 → **€1.70** · [official page](https://a.it/bit)']);
});
test('if the program has read it on another page there’s that link too',()=>{
  assert.deepEqual(rows({},ticket({watch:'https://b.it/fares'})),[BIT+' · [the page the program read](https://b.it/fares)']);
  assert.deepEqual(rows({},ticket({watch:{link:'Price list'}})),[BIT+', then “Price list”']);
  assert.deepEqual(rows({},ticket({watch:{url:'https://b.it/fares',link:'PDF'}})),[BIT+' · [the page the program read](https://b.it/fares), then “PDF”']);
  assert.deepEqual(rows({},ticket({unofficial:1,url:'https://a.it/bit_(Rome)'})),['**Rome**, BIT: €1.50 → **€1.60** · [page, not official](https://a.it/bit_%28Rome%29)']);
});
test('it doesn’t propose anything that isn’t sure, or that somebody has already dealt with',()=>{
  assert.deepEqual(rows({sure:undefined}),[],'missing for one day only');assert.deepEqual(rows({now:undefined}),[],'the new price couldn’t be read');
  assert.deepEqual(rows({},ticket({price:1.6})),[],'already corrected');assert.deepEqual(rows({},ticket({price:1.8})),[],'corrected in another way');
  assert.deepEqual(rows({},{checked:'2027-01-05'}),[],'somebody has checked the city since');
  assert.deepEqual(rows({},{},{rejected:{'rome/bit':'2027-01-05'}}),[],'rejected');assert.deepEqual(rows({},{},{rejected:{'rome/bit':'2026-06-01'}}),[BIT],'what was rejected last year is another story');
});
test('the email says what to do, and the numbers when there’s something to choose',()=>{
  const one=question([BIT]), two=question([BIT,BIT.replace('BIT','Roma 24h')]);
  assert.match(one,/\n1\. \*\*Rome\*\*, BIT: €1\.50 → \*\*€1\.60\*\* · \[official page\]\(https:\/\/a\.it\/bit\)\n/);assert.doesNotMatch(one,/numbers/);
  assert.match(two,/\n1\. .*BIT.*\n2\. .*Roma 24h.*\n/);assert.match(two,/`yes 1, no 2`/);
  for(const t of[one,two]){assert.match(t,/reply to this email/i);assert.match(t,/`yes`/);assert.match(t,/`no`/);assert.match(t,/everybody can read/i)}
  assert.deepEqual(rowsIn(two),[{n:1,text:BIT,done:false},{n:2,text:BIT.replace('BIT','Roma 24h'),done:false}]);
});
test('what has been decided is marked in its row, and the rest of the text stays the same',()=>{
  const body=question([BIT,'two','three','four']).replaceAll('\n','\r\n'), after=marked(body,{1:'yes',2:'no',4:'old'});
  assert.match(after,/\n1\. ✅ Accepted: \*\*Rome\*\*, BIT/);assert.match(after,/\n2\. ❌ Rejected: two\n/);assert.match(after,/\n3\. three\n/);assert.match(after,/\n4\. ➖ No longer needed: four\n/);
  assert.deepEqual(rowsIn(after).map(r=>r.done),[true,true,false,true]);assert.equal(after.length-body.replaceAll('\r','').length,'✅ Accepted: ❌ Rejected: ➖ No longer needed: '.length);
  assert.equal(marked(after,{1:'no'}),after,'what has been decided stays decided');
});

// ---------------------------------------------------------------- the notices on GitHub
const DAY={'rome/bit':MISSING,'rome/r24':{...MISSING,was:'8.5',now:9}}, both={cities:[{...rome,items:[...rome.items,{id:'r24',name:'Roma 24h',price:8.5,url:'https://a.it/24'}]}]}, R24='**Rome**, Roma 24h: €8.50 → **€9** · [official page](https://a.it/24)';
const today=(prices,open=[])=>{const done=[];ask(both,{prices},'who/prices',(...a)=>{done.push(a);return a[1]==='list'?JSON.stringify(open):''});return done.slice(1)};
const notice=(number,...rows)=>({number,title:ASK,body:question(rows).replaceAll('\n','\r\n')});
test('one email a day with all the new prices, and only the new ones',()=>{
  assert.deepEqual(today({}),[]);
  const[[...created],...more]=today(DAY);assert.deepEqual(more,[]);assert.deepEqual(created.slice(0,5),['issue','create','--title',ASK,'--body']);
  assert.deepEqual(rowsIn(created[5]).map(r=>r.text),[BIT,R24]);assert.match(created[5],/For @who$/,'naming the owner makes GitHub send them the whole text');
  assert.deepEqual(today(DAY,[notice(7,BIT,R24)]),[],'it doesn’t ask twice');
  const second=today(DAY,[notice(7,BIT)]);assert.equal(second.length,1);assert.deepEqual(rowsIn(second[0][5]).map(r=>[r.n,r.text]),[[1,R24]]);
  assert.equal(today(DAY,[{number:3,title:'Prices to check',body:question([BIT,R24])}]).length,1,'another notice');
});
test('when a price has been corrected by hand, or its page has changed again, the question is no longer needed',()=>{
  const[edit,...more]=today({'rome/r24':DAY['rome/r24']},[notice(7,BIT,R24)]);
  assert.deepEqual(edit.slice(0,4),['issue','edit','7','--body']);assert.deepEqual(rowsIn(edit[4]).map(r=>r.done),[true,false]);assert.deepEqual(more,[]);
  const none=today({},[notice(7,BIT,R24)]);assert.deepEqual(rowsIn(none[0][4]).map(r=>r.done),[true,true]);assert.deepEqual(none[1].slice(0,4),['issue','close','7','--comment']);assert.equal(none.length,2);
  const again=today({'rome/bit':{...MISSING,now:1.7}},[notice(7,BIT)]);assert.deepEqual(again.map(a=>a[1]),['edit','close','create']);assert.match(again[2][5],/€1\.50 → \*\*€1\.70\*\*/);
  assert.deepEqual(today({},[{...notice(7,BIT,R24),body:marked(question([BIT,R24]),{1:'yes',2:'no'})}]).map(a=>a[1]),['close'],'everything was decided, but it had stayed open');
});
