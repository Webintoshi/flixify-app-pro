import {useEffect, useMemo, useState} from 'react';
import * as SecureStore from 'expo-secure-store';
import {itemKey} from './browseCatalog.mjs';
import {createCatalog} from './catalogWork.mjs';
import {favoriteLibrary, limitMessage, resolveFavorites} from './montanaFavorites.mjs';

const empty = [];

export default function useFavorites(source, mode) {
  const [revision, refresh] = useState(0);
  const [stored, setStored] = useState(null);
  const [result, setResult] = useState(null);
  const library = useMemo(() => favoriteLibrary(source, SecureStore), [source, revision]);
  const state = stored?.library === library ? stored : null;
  const refs = state?.refs;
  const keys = useMemo(() => new Set(refs?.map(itemKey)), [refs]);

  useEffect(() => {
    let active = true;
    library.load().then(entries => {
      if (active) setStored({library, refs:entries});
    }).catch(() => {
      if (active) setStored({library, error:'Favoriler okunamadı.'});
    });
    return () => { active = false; };
  }, [library]);

  // On the home screen only compact local keys are needed. Resolve rows on
  // demand, sharing in-flight pages if a favorite is toggled while browsing.
  const catalog = useMemo(() => mode ? createCatalog(source) : null, [mode, source, revision]);
  useEffect(() => () => catalog?.controller.abort(), [catalog]);
  useEffect(() => {
    if (!catalog || !refs) return;
    let active = true;
    resolveFavorites(catalog, refs, mode, patch => {
      if (active) setResult({catalog, refs, ...patch});
    });
    return () => { active = false; };
  }, [catalog, refs, mode]);

  async function toggle(item) {
    if (!refs) return;
    try {
      const entries = await library.toggle(item);
      setStored(previous => previous?.library === library ? {library, refs:entries} : previous);
    } catch (error) {
      const writeError = error?.message === limitMessage
        ? error.message : 'Favori kaydı güncellenemedi.';
      setStored(previous => previous?.library === library ? {...previous, writeError} : previous);
    }
  }

  const visible = result?.catalog === catalog && result?.refs === refs ? result : null;
  return {
    keys, toggle, ready:!!refs, rows:visible?.rows ?? empty,
    loading:!state?.error && (!refs || (!!mode && (visible?.loading ?? true))),
    error:state?.error || visible?.error, writeError:state?.writeError,
    reload:() => refresh(value => value + 1),
  };
}
