import {useCallback, useLayoutEffect, useRef} from 'react';

// Move focus immediately. Start the guide's own cancellable debounce in
// parallel with the hero dwell, so fast repeats don't decode every backdrop.
export default function useChannelPreview(selected, requestGuide, commit) {
  const pending = useRef(null);
  const guide = useRef(null);

  const track = useCallback(item => {
    const channel = item?.kind === 'live' ? item : null;
    if (guide.current?.channel === channel && guide.current.request === requestGuide) return;
    guide.current?.release?.();
    guide.current = {channel, request: requestGuide, release: channel ? requestGuide?.(channel) : undefined};
  }, [requestGuide]);

  const cancel = useCallback(() => {
    clearTimeout(pending.current?.timer);
    pending.current = null;
  }, []);

  const flush = useCallback(() => {
    const next = pending.current;
    if (!next) return;
    cancel();
    commit(next.item, next.index);
  }, [cancel, commit]);

  const preview = useCallback((item, index) => {
    cancel();
    track(item);
    pending.current = {item, index, timer: setTimeout(flush, 150)};
  }, [cancel, flush, track]);

  // A refreshed catalogue, player opening, or restored selection supersedes
  // any pending preview. Never release a newer guide request on a stale timer.
  useLayoutEffect(() => {
    cancel();
    track(selected);
  }, [selected, track, cancel]);
  useLayoutEffect(() => () => {
    cancel();
    guide.current?.release?.();
    guide.current = null;
  }, [cancel]);

  return {preview, flush, cancel};
}
