import {useEffect, useMemo, useState} from 'react';
import {createCatalog, loadView} from './catalogWork.mjs';
import {markLibrary} from './timing';

const empty = {values:{}};

export default function useBrowseCatalog(source, revision, required, {
  screen, category, query, page, country, channelCategory, grid, favoriteRows,
}) {
  const catalog = useMemo(() => createCatalog(source), [source, revision]);
  const [snapshot, setSnapshot] = useState(null);
  const view = useMemo(() => ({screen, category, query, page, country, channelCategory, grid}),
    [screen, category, query, page, country, channelCategory, grid]);
  const saved = useMemo(() => {
    if (screen !== 'favorites') return empty;
    const values = {};
    for (const kind of catalog.kinds) {
      const rows = (favoriteRows || []).filter(item => item.scope === source.sourceVersion && item.kind === kind);
      values[kind] = {rows, total:rows.length, groups:[]};
    }
    return {values};
  }, [screen, catalog, source, favoriteRows]);
  useEffect(() => () => catalog.controller.abort(), [catalog]);
  useEffect(() => {
    let current = true;
    loadView(catalog, {...view, required}, patch => {
      if (Object.values(patch.values).some(value => value.rows?.length)) markLibrary('catalog');
      setSnapshot(previous => {
        const base = previous?.catalog === catalog && previous.view === view ? previous : empty;
        return {...base, catalog, view, ...patch, values:{...base.values, ...patch.values}};
      });
    }, () => current);
    return () => { current = false; };
  }, [catalog, view, required]);

  const state = screen === 'favorites' ? saved :
    snapshot?.catalog === catalog && snapshot.view === view ? snapshot : empty;
  return {read:catalog, values:state.values, pageView:state.pageView, total:state.total};
}
