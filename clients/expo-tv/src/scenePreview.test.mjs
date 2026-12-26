import assert from 'node:assert/strict';
import test from 'node:test';
import {canPreview, clock, matchesPreview, seekKeys, sceneLeft, scenePosition} from './scenePreview.mjs';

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

function remote() {
  let now = 0, job;
  const moves = [];
  const keys = seekKeys(step => moves.push(step / 1000), () => moves.push('up'), () => now,
    (fn, delay) => { job = {fn, at:now+delay}; }, () => { job = null; });
  function advance(ms) {
    const end = now + ms;
    while (job && job.at <= end) {
      now = job.at;
      const {fn} = job;
      job = null;
      fn();
    }
    now = end;
  }
  return {...keys, moves, advance};
}

test('tap, native repeats, release-only and dedicated media buttons never double seek', () => {
  const r = remote();
  r.handle('right',0,true);
  r.advance(80);
  r.handle('right',0,true);
  r.handle('right',1,true);
  r.handle('left',undefined,true);
  r.handle('fastForward',1,false);
  r.advance(900);
  assert.deepEqual(r.moves,[10,'up',-10,'up',10,'up']);
  assert.equal(r.handle('up',1,true),false);
});

test('hold accelerates in both directions, resets on reversal, and stops immediately on key up', () => {
  const r = remote();
  r.handle('right',0,true);
  r.advance(3600);
  assert.equal(r.moves[0],10);
  assert.ok(r.moves.includes(20));
  assert.equal(r.moves.at(-1),40);
  r.handle('left',0,true);
  r.handle('right',1,true);
  assert.equal(r.moves.at(-1),-10);
  r.advance(4000);
  r.handle('longLeft',0,true);
  r.advance(3000);
  assert.equal(r.moves.at(-1),-60);
  r.handle('left',1,true);
  const stopped = r.moves.slice();
  r.advance(2000);
  assert.deepEqual(r.moves,stopped);
});

test('toolbar tap moves focus, hold scrubs, background cancellation and lost key up stop timers', () => {
  const r = remote();
  r.handle('left',0,false);
  r.advance(250);
  r.handle('left',1,false);
  assert.deepEqual(r.moves,[]);
  r.handle('right',0,false);
  r.advance(410);
  r.cancel();
  r.advance(4000);
  assert.deepEqual(r.moves,[10]);
  r.handle('left',0,true);
  r.advance(9000);
  assert.equal(r.moves.at(-1),'up');
});

test('RN TV long presses start at detection and reach 60 seconds without repeat events', () => {
  for (const [type, sign] of [['longRight',1], ['longLeft',-1]]) {
    const r = remote();
    r.handle(type,0,false);
    assert.deepEqual(r.moves,[sign * 10]);
    r.advance(8000);
    assert.equal(r.moves.at(-1),sign * 60);
    assert.ok(!r.moves.includes('up'));
    r.handle(type,1,true);
    const stopped = r.moves.slice();
    r.advance(1500);
    r.handle(type,1,true);
    assert.deepEqual(r.moves,stopped);
    assert.equal(stopped.filter(step => step === 'up').length,1);
  }
});

test('late long-key release after cancellation cannot seek again', () => {
  const r = remote();
  r.handle('longRight',0,true);
  r.cancel();
  r.handle('longRight',1,true);
  assert.deepEqual(r.moves,[10]);
});

test('quick release distinguishes a completed hold from a burst of taps', () => {
  const releases = [];
  const keys = seekKeys(() => {}, held => releases.push(held));
  keys.handle('right',1,true);
  keys.handle('longLeft',0,false);
  keys.handle('longLeft',1,true);
  assert.deepEqual(releases,[false,true]);
});
