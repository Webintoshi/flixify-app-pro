// Leave the decoder inside the last second instead of seeking past EOS.
export function scenePosition(position, duration, delta = 0) {
  return Math.max(0, Math.min(Math.max(0, duration - 1000), Math.round(position + delta)));
}

export function sceneLeft(track, frame, position, duration) {
  return Math.min(Math.max(0, track - frame), Math.max(0, track * position / duration - frame / 2));
}

export function canPreview({live, audioOnly, status, progress}) {
  return !live && !audioOnly && (status === 'playing' || status === 'paused') &&
    progress.seekable && Number.isFinite(progress.durationMs) && progress.durationMs > 1000;
}

export function matchesPreview(event, id, requestId, position) {
  return event.measurementId === id && event.requestId === requestId && event.positionMs === position;
}

export function clock(milliseconds) {
  const seconds = Math.floor(milliseconds / 1_000);
  const hours = Math.floor(seconds / 3_600);
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(hours ? 2 : 1, '0');
  const tail = String(seconds % 60).padStart(2, '0');
  return hours ? hours + ':' + minutes + ':' + tail : minutes + ':' + tail;
}

// RN TV can send just UP for taps, or one long DOWN / UP pair without repeats.
// Drive the cursor with one clock so the speed is independent of that repeat rate.
export function seekKeys(move, release, now = () => performance.now(), later = setTimeout, clear = clearTimeout) {
  let held = null;
  let timer;
  function cancel() {
    clear(timer);
    held = null;
  }
  function step(press) {
    const elapsed = now() - press.since;
    const seconds = elapsed >= 6500 ? 60 : elapsed >= 3400 ? 40 : elapsed >= 1500 ? 20 : 10;
    press.moved = true;
    move(press.sign * seconds * 1000);
  }
  function repeat(press) {
    if (held !== press) return;
    // Never leave a lost key-up running after a remote disconnect.
    if (now() - press.last > (press.long ? 35000 : 8500)) {
      cancel();
      release();
      return;
    }
    press.repeated = true;
    step(press);
    timer = later(() => repeat(press), 250);
  }
  function handle(type, action, direct) {
    const sign = ['left','longLeft','rewind'].includes(type) ? -1 :
      ['right','longRight','fastForward'].includes(type) ? 1 : 0;
    if (!sign) return false;
    const long = type === 'longLeft' || type === 'longRight';
    const quick = direct || type === 'rewind' || type === 'fastForward';
    if (Number(action) === 0) {
      if (held?.sign === sign) {
        held.last = now();
        if (long) held.long = true;
        return true;
      }
      cancel();
      const press = {sign, long, since:now(), last:now(), moved:false, repeated:false};
      held = press;
      if (quick || long) step(press);
      timer = later(() => repeat(press), long ? 250 : 400);
      return true;
    }
    // An UP can arrive after cancel, blur, a direction change or a timeout.
    if ((held && held.sign !== sign) || (!held && long)) return true;
    const press = held;
    cancel();
    // A short tap on visible buttons is reserved for native focus navigation.
    if (!press && quick) move(sign * 10000);
    if (press?.moved || (!press && quick)) release(!!(press?.long || press?.repeated));
    return true;
  }
  return {handle, cancel};
}
