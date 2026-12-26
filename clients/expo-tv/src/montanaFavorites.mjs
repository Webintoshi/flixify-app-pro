import {allowedKinds} from './browseCatalog.mjs';
import {validId} from './catalog.mjs';

// The Montana web library is device-local. Keep only lookup fields, never
// artwork, playback links, subscription details or profile credentials.
const capacity = 24;
export const limitMessage = 'Bu listede en fazla 24 favori saklanabilir.';
function reference({kind, id, categoryId, title}) {
  if (!validId(id) || !validId(categoryId) || typeof title !== 'string' ||
      /:\/\/|[\x00-\x1f]|(?:token|username|password|authorization)=/i.test(title)) return null;
  // A 12 UTF-16 unit search prefix keeps even 24 maximum-length references
  // (two 15-digit ids each, three UTF-8 bytes per unit) under 2 KiB per kind.
  const query = title.trim().slice(0,12).replace(/[\uD800-\uDBFF]$/, '');
  if (!query || /[\uD800-\uDFFF]/u.test(query)) return null;
  return {kind, id, categoryId, title:query};
}

function decode(kind, value) {
  if (!value || value.length > 2048) return [];
  let entries;
  try { entries = JSON.parse(value); } catch { return []; }
  if (!Array.isArray(entries)) return [];
  const refs = [];
  for (const entry of entries.slice(0,capacity)) {
    if (!Array.isArray(entry)) continue;
    const [id, categoryId, title] = entry;
    const ref = reference({kind, id, categoryId, title});
    if (ref && !refs.some(other => other.id === id)) refs.push(ref);
  }
  return refs;
}

export function favoriteLibrary(source, storage) {
  const scope = source.sourceVersion;
  const kinds = ['tam','sinema','spor'].includes(source.family) ? allowedKinds(source.family) : [];
  const key = kind => 'flixify.tv.favorites.v1.' + scope + '.' + kind;
  let refs;
  let pending = Promise.resolve();

  async function load() {
    refs = (await Promise.all(kinds.map(async kind => decode(kind, await storage.getItemAsync(key(kind)))))).flat();
    return refs;
  }

  function toggle(item) {
    const ref = reference(item);
    if (!refs || !ref || item.scope !== scope || !kinds.includes(ref.kind)) {
      throw Error('Favori kaydı geçersiz.');
    }
    // Serialize remote-control taps so two writes cannot lose each other.
    const change = pending.then(async () => {
      const same = refs.filter(row => row.kind === ref.kind);
      const next = same.filter(row => row.id !== ref.id);
      if (next.length === same.length) {
        if (next.length >= capacity) throw Error(limitMessage);
        next.unshift(ref);
      }
      await storage.setItemAsync(key(ref.kind), JSON.stringify(next.map(row => [row.id, row.categoryId, row.title])));
      refs = next.concat(refs.filter(row => row.kind !== ref.kind));
      return refs;
    });
    pending = change.catch(() => {});
    return change;
  }

  return {load, toggle};
}

export async function resolveFavorites(catalog, refs, mode, publish) {
  const pending = refs.filter(ref => catalog.kinds.includes(ref.kind) && (mode === true || mode === ref.kind));
  const rows = [];
  let failed = false;
  const {signal} = catalog.controller;
  // Match live-data.js's concurrency limit. Only return fresh catalog rows
  // whose id and permitted category both still match the stored reference.
  for (let index = 0; index < pending.length && !signal.aborted; index += 3) {
    const batch = await Promise.allSettled(pending.slice(index,index + 3).map(async ref => {
      const {kind, categoryId, id, title} = ref;
      const page = await catalog.page(kind, {categoryId, query:title, limit:60});
      return page.rows.find(item => item.kind === kind && item.id === id && item.categoryId === categoryId);
    }));
    if (signal.aborted) return;
    for (const result of batch) {
      if (result.status === 'rejected') failed = true;
      else if (result.value) rows.push(result.value);
    }
    publish({rows:[...rows], loading:index + 3 < pending.length, error:failed ? 'Bazı favoriler yüklenemedi.' : ''});
  }
  if (!pending.length && !signal.aborted) publish({rows:[], loading:false});
}
