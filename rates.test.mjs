import {test} from 'node:test';
import assert from 'node:assert/strict';
import {updated} from './rates.mjs';

const OLD={date:'2026-12-23',values:{GBP:.8367,HUF:366.83,BAM:1.95583}};
const today=(eur,date='2027-01-10')=>({date,eur:{gbp:.8367,huf:366.83,bam:1.95583,...eur}});

test('if no rate has moved by at least 1% nothing changes, so the app doesn’t download the prices again for nothing',()=>{
  assert.equal(updated(OLD,today({gbp:.8437,huf:369.9})),null);
});
test('if one has moved it updates them all, with the date of the day',()=>{
  assert.deepEqual(updated(OLD,today({gbp:.8512345,huf:369.912345})),{date:'2027-01-10',values:{GBP:.8512,HUF:369.9,BAM:1.9558}});
});
test('a jump over 30% or a missing rate isn’t believable: it stops and says so',()=>{
  assert.equal(updated(OLD,today({gbp:.95})).values.GBP,.95,'a bad week for a currency');
  assert.throws(()=>updated(OLD,today({gbp:1.2})),/GBP.*0\.8367.*1\.2/);
  assert.throws(()=>updated(OLD,today({huf:undefined})),/HUF/);
  assert.throws(()=>updated(OLD,today({huf:'366'})),/HUF/);
  assert.throws(()=>updated(OLD,{date:'yesterday',eur:today({gbp:.85}).eur}),/yesterday/);
});
test('it doesn’t go back to an older date',()=>{
  assert.equal(updated(OLD,today({gbp:.9},'2026-12-20')),null);
});
