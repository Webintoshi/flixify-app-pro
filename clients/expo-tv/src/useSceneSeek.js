import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {AppState} from 'react-native';
import {scenePosition, seekKeys} from './scenePreview.mjs';

// A hold moves just the cursor. Only release (quick mode) or OK (preview
// mode) submits a destination to the decoder, even across many key repeats.
export default function useSceneSeek({measurementId, progress, surface, enter, leave, allowed}) {
  const [view, update] = useState(null);
  const cursor = useRef(null);
  const callbacks = useRef(null);
  const keys = useMemo(() => seekKeys(
    delta => callbacks.current.move(delta),
    held => callbacks.current.release(held)
  ), []);
  function publish(value) {
    cursor.current = value;
    update(value);
  }
  const cancel = useCallback(() => {
    keys.cancel();
    if (cursor.current) {
      publish(null);
      callbacks.current.leave();
    }
  }, [keys]);
  useEffect(() => {
    const app = AppState.addEventListener('change', state => {
      if (state !== 'active') cancel();
    });
    const blur = AppState.addEventListener('blur', cancel);
    return () => {
      app.remove();
      blur.remove();
      keys.cancel();
      cursor.current = null;
    };
  }, [measurementId, keys, cancel]);

  function move(delta) {
    const current = cursor.current;
    if (current?.committing || (!current && !allowed())) return;
    const {durationMs, positionMs} = progress.current;
    if (!current) enter();
    const position = scenePosition(current?.position ?? positionMs, durationMs, delta);
    publish({position, duration:durationMs, delta, quick:current?.quick ?? delta !== 0, released:false});
  }

  const commit = useCallback(async (fromHold = false) => {
    const target = cursor.current;
    if (!target || target.committing) return;
    keys.cancel();
    const request = {...target, committing:true};
    publish(request);
    const ok = await surface.current?.seekTo(target.position, measurementId).catch(() => false);
    if (cursor.current !== request) return;
    if (ok) {
      publish(null);
      callbacks.current.leave(target.position, target.quick, fromHold);
    } else {
      publish({...target, quick:false, error:true, delta:0});
    }
  }, [measurementId, keys, surface]);

  useLayoutEffect(() => {
    callbacks.current = {move, leave, release(held) {
      const current = cursor.current;
      if (!current || current.committing) return;
      // Only taps need a brief window to combine consecutive commands.
      if (held && current.quick) commit(true);
      else publish({...current, released:true});
    }};
  });
  useEffect(() => {
    if (!view?.quick || !view.released || view.committing) return;
    const timer = setTimeout(commit, 280);
    return () => clearTimeout(timer);
  }, [view, commit]);
  function handle(event, direct) {
    if (!cursor.current && !allowed()) return false;
    return keys.handle(event.eventType, event.eventKeyAction, direct || !!cursor.current);
  }
  return {view, handle, cancel, commit, open:() => move(0), skip:delta => { move(delta); callbacks.current.release(); }};
}
