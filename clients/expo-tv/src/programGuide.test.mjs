import assert from 'node:assert/strict';
import test from 'node:test';
import {programs, onAir, homeWindow, recentLineup} from './programGuide.mjs';

const start = 1800000000000;
const entry = {title:'Gün Işığı', description:'Haberler\nve hava', start, end:start+3600000};

test('Montana guide reads only the chosen channel and handles milliseconds and overlaps', () => {
  const rows = programs({channels:{7: [
    {title:'Spor', start:start+3600000, end:start+7200000}, entry, entry,
    {...entry,end:start}, null,
  ], 8:[entry]}},'7');
  assert.equal(rows.length, 2);
  assert.equal(onAir(rows, start - 1), undefined);
  assert.equal(onAir(rows, start).now, 'Gün Işığı');
  assert.equal(onAir(rows, start).description, 'Haberler ve hava');
  assert.equal(onAir(rows, start).next, 'Spor');
  assert.equal(onAir(rows, start + 3600000).now, 'Spor');
  assert.equal(onAir(rows, start + 7200000), undefined);
});

test('missing guide leaves the station available without invented metadata', () => {
  for (const payload of [null, {}, {channels:{8:[entry]}}, {channels:{7:[{...entry, title:''}]}}])
    assert.deepEqual(programs(payload,'7'), []);
  assert.equal(programs({channels:{7:[{...entry,cover:'file:///image'}]}},'7')[0].art, '');
});

test('preview never hides the channel selected beyond card fourteen and recents require current access', () => {
  const rows = Array.from({length:30}, (_, i) => ({id:String(i+1)}));
  assert.equal(homeWindow(rows).length, 14);
  assert.equal(homeWindow(rows, '15')[0].id, '15');
  assert.equal(homeWindow(rows, '99')[0].id, '1');
  assert.equal(homeWindow(rows, '30').length, 14);
  assert.equal(homeWindow(rows, '30').at(-1).id, '30');
  assert.deepEqual(recentLineup(rows, ['99', '15', '1']), [rows[14],rows[0]]);
});
