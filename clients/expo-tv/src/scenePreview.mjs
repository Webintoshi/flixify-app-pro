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
