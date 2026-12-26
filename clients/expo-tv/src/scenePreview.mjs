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

// Android sends a DOWN, zero or more repeat DOWNs, then one UP. Other
// remotes may send only the release. React immediately without double stepping.
export function previewKeys() {
  let held = null;
  let lastMove = 0;
  return (type, action, now) => {
    const step = type === 'left' ? -10000 : type === 'right' ? 10000 : 0;
    if (!step) return 0;
    if (Number(action) !== 0) {
      const alreadyMoved = held === type;
      held = null;
      return alreadyMoved ? 0 : step;
    }
    if (held === type && now - lastMove < 125) return 0;
    held = type;
    lastMove = now;
    return step;
  };
}
