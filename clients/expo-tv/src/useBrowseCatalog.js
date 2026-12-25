import {useEffect, useMemo, useState} from 'react';
import {categories, directoryItems, fold, items, kinds} from './catalog.mjs';
import {curateChannels} from './liveLineup.mjs';
import {catalogRequest} from './network';
import {markLibrary} from './timing';

const empty = {};

function createCatalog(source) {
  const controller = new AbortController();
  const cache = new Map();
  const request = (action, params) => catalogRequest(source, action, params, controller.signal);
  function cached(key, read) {
    if (!cache.has(key)) {
      cache.set(key, read().catch(error => {
        cache.delete(key);
        throw error;
      }));
    }
    return cache.get(key);
  }

  const groups = kind => cached('groups:' + kind, async () => categories(source, kind, await request(kinds[kind][1])));

  async function directory(kind) {
    const [allowed, raw] = await Promise.all([groups(kind), request(kinds[kind][2])]);
    const rows = directoryItems(source, kind, allowed, raw);
    return {groups: allowed, rows: kind === 'live' ? curateChannels(rows) : rows};
  }

  async function preview(kind) {
    const allowed = await groups(kind);
    const featured = kind === 'movie' ? allowed.filter(group => fold(group.name).includes('vizyon')) : [];
    for (const group of [...new Set([...featured, ...allowed])]) {
      if (controller.signal.aborted) return {rows: []};
      const raw = await request(kinds[kind][2], {category_id: group.id});
      const rows = items(source, kind, group, raw);
      if (rows.length) return {rows: rows.slice(0, 60)};
    }
    return {rows: []};
  }

  function load(key) {
    return cached('browse:' + key, () => key.startsWith('preview:') ? preview(key.slice(8)) : directory(key));
  }

  return {controller, request, cached, load};
}

export default function useBrowseCatalog(source, revision, required) {
  const catalog = useMemo(() => createCatalog(source), [source, revision]);
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => () => catalog.controller.abort(), [catalog]);
  useEffect(() => {
    let current = true;
    function remember(key, result) {
      if (!current) return;
      setSnapshot(previous => ({
        catalog,
        values: {...(previous?.catalog === catalog ? previous.values : empty), [key]: result},
      }));
    }
    for (const key of required.split(',').filter(Boolean)) {
      catalog.load(key).then(result => {
        if (current && result.rows.length) markLibrary('catalog');
        remember(key, result);
      }, error => remember(key, {error: error.message}));
    }
    return () => { current = false; };
  }, [catalog, required]);

  return {read: catalog, values: snapshot?.catalog === catalog ? snapshot.values : empty};
}
