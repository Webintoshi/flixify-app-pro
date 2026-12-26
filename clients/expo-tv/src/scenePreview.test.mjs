import assert from 'node:assert/strict';
import test from 'node:test';
import {canPreview, clock, matchesPreview, previewKeys, sceneLeft, scenePosition} from './scenePreview.mjs';

test('a preview is offered only for a playing or paused seekable video', () => {
  const progress = {durationMs: 75000, seekable: true};
  const video = {progress, status: 'playing'};
  assert.ok(canPreview(video));
  assert.ok(canPreview({...video, status: 'paused'}));
  for (const change of [{live: true}, {audioOnly: true}, {status: 'opening'}, {status: 'error'},
    {status: 'expired'}, {status: 'ended'}, {progress: {...progress, seekable: false}},
    {progress: {...progress, durationMs: Infinity}}, {progress: {...progress, durationMs: 0}}]) {
    assert.ok(!canPreview({...video, ...change}));
  }
});

test('ten second steps remain inside the video, including at the end', () => {
  assert.equal(scenePosition(3121, 75000, 10000), 13121);
  assert.equal(scenePosition(3020, 75000, -10000), 0);
  assert.equal(scenePosition(72000, 75000, 10000), 74000);
  assert.equal(scenePosition(0, 1000, 10000), 0);
  assert.equal(clock(0), '0:00');
  assert.equal(clock(3645000), '1:00:45');
});

test('the thumbnail stays within both ends of the timeline', () => {
  assert.equal(sceneLeft(888, 232, 0, 75000), 0);
  assert.equal(sceneLeft(888, 232, 37500, 75000), 328);
  assert.equal(sceneLeft(888, 232, 74000, 75000), 656);
  assert.equal(sceneLeft(420, 138, 74000, 75000), 282);
});

test('discard stale images after movement, re-entry or a change of source', () => {
  const event = {measurementId: 42, requestId: 9, positionMs: 13500};
  assert.ok(matchesPreview(event, 42, 9, 13500));
  assert.ok(!matchesPreview(event, 42, 9, 3500));
  assert.ok(!matchesPreview(event, 42, 10, 13500));
  assert.ok(!matchesPreview(event, 43, 9, 13500));
});

test('single taps and held arrows move once per step, including release-only remotes', () => {
  const key = previewKeys();
  assert.equal(key('right', 0, 1), 10000);
  assert.equal(key('right', 1, 26), 0);
  assert.equal(key('left', 0, 100), -10000);
  assert.equal(key('left', 0, 170), 0);
  assert.equal(key('left', 0, 225), -10000);
  assert.equal(key('left', 1, 250), 0);
  assert.equal(key('right', 1, 300), 10000);
  assert.equal(key('left', undefined, 400), -10000);
  assert.equal(key('down', 1, 425), 0);
});
