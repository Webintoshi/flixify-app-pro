import {useEffect, useMemo, useRef, useState} from 'react';
import {favoriteKeys, matchingFavoriteIds} from './browseCatalog.mjs';

const empty = new Set();

export default function useFavorites(source, request) {
  const controller = useMemo(() => new AbortController(), [source]);
  const [library, setLibrary] = useState({controller: null});
  const state = library.controller === controller ? library : {};
  const keys = state.keys ?? empty;
  const [revision, setRevision] = useState(0);
  const writing = useRef(new Set());
  const reading = useRef(false);
  useEffect(() => () => controller.abort(), [controller]);
  useEffect(() => {
    let active = true;
    reading.current = true;
    setLibrary({controller, loading: true});
    request(source.accountId, controller.signal).then(raw => {
      const saved = favoriteKeys(raw, source.sourceVersion);
      if (active) setLibrary({controller, keys: saved});
    }).catch(error => {
      if (active) setLibrary({controller, error: error.message});
    }).finally(() => {
      if (active) reading.current = false;
    });
    return () => { active = false; };
  }, [source, request, revision, controller]);

  async function toggle(item) {
    if (!state.keys || reading.current || item.scope !== source.sourceVersion || controller.signal.aborted) return;
    const key = item.kind + ':' + item.id;
    if (writing.current.has(key)) return;
    writing.current.add(key);
    try {
      const saved = matchingFavoriteIds(keys, item);
      const method = saved.length ? 'DELETE' : 'PUT';
      for (const id of saved.length ? saved : [item.id]) {
        const result = await request(source.accountId, controller.signal, {
          method,
          body: {ref: {source: 'personal', sourceVersion: source.sourceVersion, kind: item.kind, id}},
        });
        if (result.ok !== true) throw Error('Favori kaydı güncellenemedi.');
        if (controller.signal.aborted) return;
        setLibrary(previous => {
          const next = new Set(previous.keys);
          const changed = item.kind + ':' + id;
          if (method === 'PUT') next.add(changed);
          else next.delete(changed);
          return {...previous, keys: next, writeError: ''};
        });
      }
    } catch (error) {
      if (!controller.signal.aborted) setLibrary(previous => ({...previous, writeError: error.message}));
    } finally {
      writing.current.delete(key);
    }
  }

  return {
    keys, toggle, ready: !!state.keys, loading: !state.keys && !state.error,
    error: state.error, writeError: state.writeError,
    reload: () => {
      if (writing.current.size || reading.current) return;
      reading.current = true;
      setRevision(value => value + 1);
    },
  };
}
