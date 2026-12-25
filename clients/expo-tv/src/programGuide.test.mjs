import assert from 'node:assert/strict';
import test from 'node:test';
import {programs, onAir, homeWindow, recentLineup} from './programGuide.mjs';

const b64 = value => Buffer.from(value).toString('base64');
const entry = {title: b64('Gün Işığı'), description: b64('Haberler\nve hava'), start_timestamp: '1800000000', stop_timestamp: 1800003600};
const start = Number(entry.start_timestamp) * 1000;

test('provider guide is sorted, bounded and stops at the end of each slot', () => {
  const rows = programs({epg_listings: [
    {title: b64('Spor'), start_timestamp: 1800003600, end_timestamp: 1800007200}, entry,
    {...entry, title: 'invalid***'}, {...entry, stop_timestamp: 1800000000}, null,
  ]});
  assert.equal(rows.length, 2);
  assert.equal(onAir(rows, start - 1), undefined);
  assert.equal(onAir(rows, start).now, 'Gün Işığı');
  assert.equal(onAir(rows, start).description, 'Haberler ve hava');
  assert.equal(onAir(rows, start).next, 'Spor');
  assert.equal(onAir(rows, start + 3600000).now, 'Spor');
  assert.equal(onAir(rows, start + 7200000), undefined);
});

test('malformed or missing guide leaves the station available without invented metadata', () => {
  for (const payload of [null, {}, {epg_listings:Array(25).fill(entry)}, {epg_listings:[{...entry, title:'/w=='}]}]) {
    assert.deepEqual(programs(payload), []);
  }
  assert.equal(programs({epg_listings:[{...entry, cover:'file:///image'}]})[0].art, '');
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
