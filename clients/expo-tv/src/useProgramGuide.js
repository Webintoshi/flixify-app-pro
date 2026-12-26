import {useCallback, useEffect, useMemo, useState} from 'react';
import {onAir, programs} from './programGuide.mjs';


// One active request per focus path, bound to the authorized catalog and
// session lifetime. Guide failures must not interrupt playback or navigation.
export default function useProgramGuide(source, channels, playingId) {
  const store = useMemo(() => ({
    allowed: new Set(channels), rows: new Map(), requests: new Map(), current: null,
  }), [source, channels]);
  const [revision, refresh] = useState(0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick(t => t + 1), 30000);
    return () => {
      clearInterval(timer);
      clearTimeout(store.timer);
      for (const task of store.requests.values()) task.abort();
    };
  }, [store]);

  const fetchOne = useCallback(item => {
    if (!store.allowed.has(item) || item.scope !== source.sourceVersion) return;
    if (item.liveCategory === 'radio' || !item.categoryId) return;
    const key = item.id;
    if (store.rows.get(key)?.until > Date.now() || store.requests.has(key)) return;
    for (const [id, job] of store.requests) {
      if (id !== playingId && id !== key) {
        job.abort();
        store.requests.delete(id);
      }
    }
    const controller = new AbortController();
    store.requests.set(key, controller);
    Promise.resolve().then(() => source.request(
      'guide?categoryId=' + item.categoryId + '&ids=' + key, {signal: controller.signal}))
      .then(data => programs(data,key)).catch(() => []).then(rows => {
        if (controller.signal.aborted) return;
        store.requests.delete(key);
        const time = Date.now();
        const now = onAir(rows, time);
        const until = now ? Math.min(now.end, time + 300000) : time + 60000;
        store.rows.delete(key);
        store.rows.set(key, {rows, until});
        if (store.rows.size > 48) store.rows.delete(store.rows.keys().next().value);
        refresh(n => n + 1);
      });
  }, [store, source, playingId]);

  const requestGuide = useCallback(item => {
    if (!store.allowed.has(item)) return;
    clearTimeout(store.timer);
    store.current = item;
    store.timer = setTimeout(() => fetchOne(item), 120);
    return () => {
      if (store.current !== item) return;
      clearTimeout(store.timer);
      store.current = null;
    };
  }, [store, fetchOne]);

  useEffect(() => {
    const current = playingId && channels.find(channel => channel.id === playingId);
    if (current) fetchOne(current);
    if (tick > 0 && store.current && store.current !== current) fetchOne(store.current);
  }, [playingId, channels, store, tick, fetchOne]);

  const guideFor = useCallback(item => onAir(store.rows.get(item?.id)?.rows, Date.now()), [store, revision, tick]);
  return {guideFor, requestGuide};
}
