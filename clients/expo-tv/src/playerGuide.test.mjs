import assert from 'node:assert/strict';
import test from 'node:test';
import {guideSelection, slotTime} from './playerGuide.mjs';

test('guide commits by channel ID beyond the home shelf and ignores stale or playing channels', () => {
  const channels = Array.from({length: 40}, (_, i) => ({id: String(i + 1)}));
  assert.equal(guideSelection(channels, 13, '15'), 14);
  assert.equal(guideSelection(channels, 13, '14'), null);
  assert.equal(guideSelection(channels, 13, '1'), 0);
  assert.equal(guideSelection(channels.slice(0, 14), 13, '15'), null);
  assert.equal(guideSelection(channels.slice().reverse(), 26, '15'), 25);
});

test('live times cross midnight, round minutes up, and disappear outside the supplied slot', () => {
  const start = new Date(2026, 0, 1, 23, 30).getTime();
  const end = start + 3600000;
  assert.deepEqual(slotTime({start, end}, start + 1800000), {range: '23.30 – 00.30', remaining: 30, width: '50%'});
  assert.equal(slotTime({start, end}, end - 1).remaining, 1);
  for (const entry of [null, {}, {start, end: start}, {start, end: Infinity}]) assert.equal(slotTime(entry, start), null);
  assert.equal(slotTime({start, end}, end), null);
  assert.equal(slotTime({start, end}, start - 1), null);
});
