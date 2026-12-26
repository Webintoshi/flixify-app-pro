import {catalogPage, shelfPage, validId} from './catalog.mjs';
import {allowedKinds, pageSize} from './browseCatalog.mjs';
import {channelCountry, liveGroupId, popularChannels} from './liveLineup.mjs';

const blank = {rows:[], groups:[], total:0, more:false};
const failed = {error:'Katalog yüklenemedi.'};
const cacheSize = 48;
const expiry = 90_000;

export function createCatalog(source) {
  const controller = new AbortController();
  const cache = new Map();
  const kinds = allowedKinds(source.family);
  const request = (path, options) => source.request(path, {...options, signal:controller.signal});
  function cached(key, read) {
    if (controller.signal.aborted) return Promise.reject(Error('Katalog kapatıldı.'));
    const entry = cache.get(key);
    if (entry && entry.until > Date.now()) return entry.value;
    // Share in-flight pages between the home rail and the live hub. Failed
    // requests must be retryable and a new member/profile starts a fresh cache.
    const value = Promise.resolve().then(() => {
      if (controller.signal.aborted) throw Error('Katalog kapatıldı.');
      return read();
    }).catch(error => {
      if (cache.get(key)?.value === value) cache.delete(key);
      throw error;
    });
    cache.delete(key);
    cache.set(key, {until:Date.now() + expiry, value});
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value);
    return value;
  }

  function page(kind, {offset = 0, limit = pageSize, categoryId = '', query = ''} = {}) {
    if (!kinds.includes(kind)) return Promise.resolve(blank);
    if ((categoryId && !validId(categoryId)) || !Number.isInteger(offset) || offset < 0 || offset > 999999 ||
        !Number.isInteger(limit) || limit < 1 || limit > 60) return Promise.reject(Error('Geçersiz katalog sayfası.'));
    const q = query.trim().slice(0,100).replace(/[\uD800-\uDBFF]$/, '');
    const path = 'catalog?kind=' + kind + '&limit=' + limit + '&offset=' + offset +
      (categoryId ? '&categoryId=' + categoryId : '') + (q ? '&q=' + encodeURIComponent(q) : '');
    return cached(path, async () => {
      const result = catalogPage(source, kind, await request(path), categoryId);
      if (categoryId || q) result.filtered = true;
      return result;
    });
  }

  async function preview(kind) {
    if (!kinds.includes(kind)) return blank;
    // The website's first series shelf is the latest ten titles in catalog order.
    if (kind === 'series') return page(kind, {limit:10});
    const path = 'shelves?kind=movie&limit=5';
    const shelves = await cached(path, async () => shelfPage(source, kind, await request(path)));
    return shelves.rows.length || !shelves.total ? shelves : page(kind, {limit:10});
  }

  async function homeLive(show, active) {
    if (source.family === 'spor') return show(await page('live', {limit:12}));
    const first = await page('live', {categoryId:'1', limit:60});
    if (!active()) return;
    const main = popularChannels([first]);
    const fallback = first.rows.length ? first : await page('live', {limit:12});
    show({...fallback, rows:main.length ? main : fallback.rows.slice(0,12)});
    if (!active()) return;
    const extras = [['3',''], ['4',''], ['3','TRT Spor']].filter(([id]) => first.groups.some(group => group.id === id));
    if (!extras.length) return;
    const rest = await Promise.allSettled(extras.map(([categoryId, query]) => page('live', {categoryId, query, limit:60})));
    const rows = popularChannels([first, ...rest.filter(entry => entry.status === 'fulfilled').map(entry => entry.value)]);
    if (rows.length > main.length) show({...first, rows});
  }

  async function hub({country, channelCategory}, show, active) {
    const selected = liveGroupId(channelCategory);
    // Reuse home data to resolve the first channel group in the member's own
    // order, even for sports-only profiles without a national channel group.
    const initial = validId(selected) ? selected : source.family === 'spor' ? '' : '1';
    let result = await page('live', {categoryId:initial, limit:initial ? 60 : 12});
    if (!active()) return;
    const groups = result.groups.filter(group => !country || channelCountry(group) === country);
    const categoryId = groups.find(group => group.id === selected)?.id || groups[0]?.id;
    if (!categoryId) return show({...result, rows:[]});
    if (categoryId !== initial) result = await page('live', {categoryId, limit:60});
    show(result);
    if (selected === 'favorite' || selected === 'recent') return;
    // The hub supports continuous channel changes. Leave time for the first
    // frame and stop immediately when the viewer changes tabs or categories.
    const seen = new Set(result.rows.map(item => item.id));
    let rows = result.rows;
    for (let offset = 60; active() && result.more && offset < result.total; offset += 60) {
      await new Promise(resolve => setTimeout(resolve, 60));
      if (!active()) return;
      try {
        result = await page('live', {categoryId, limit:60, offset});
      } catch {
        return show({...result, rows, ...failed});
      }
      if (!active() || !result.rows.length) return;
      const fresh = result.rows.filter(item => !seen.has(item.id));
      if (!fresh.length) return;
      for (const item of fresh) seen.add(item.id);
      rows = rows.concat(fresh);
      show({...result, rows});
    }
  }

  return {controller, cached, request, kinds, page, preview, homeLive, hub};
}

function pagination(total, requested) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(requested, pages));
  return {page, pages, offset:(page - 1) * pageSize};
}

async function archive(catalog, {kind, query, categoryId, page = 1}) {
  const parameters = {query, categoryId, offset:(page - 1) * pageSize};
  let result = await catalog.page(kind, parameters);
  const bounds = pagination(result.total, page);
  if (parameters.offset !== bounds.offset && result.total) {
    result = await catalog.page(kind, {...parameters, offset:bounds.offset});
  }
  return {values:{[kind]:result}, total:result.total, pageView:{...bounds, rows:result.rows}};
}

// Montana pages one kind and category at a time. For a combined search use
// the server totals to locate the requested window across these result sets.
async function combined(catalog, filters, query, page, active) {
  const values = {};
  const first = [];
  for (let i = 0; i < filters.length && active(); i += 3) {
    const batch = filters.slice(i, i + 3);
    const pages = await Promise.all(batch.map(async filter => {
      const {kind, categoryId} = filter;
      try {
        const view = await catalog.page(kind, {categoryId, query});
        return {...filter, view};
      } catch {
        values[kind] = failed;
      }
    }));
    first.push(...pages.filter(Boolean));
  }
  const total = first.reduce((sum, entry) => sum + entry.view.total, 0);
  const bounds = pagination(total, page);
  let skip = bounds.offset;
  let count = pageSize;
  const rows = [];
  for (const {kind, categoryId, view} of first) {
    if (!active()) break;
    const previous = values[kind];
    const result = previous?.rows ? previous : {...view, rows:[], total:0};
    values[kind] = result;
    result.total += view.total;
    if (!count) continue;
    if (skip >= view.total) {
      skip -= view.total;
      continue;
    }
    const current = skip ? await catalog.page(kind, {query, categoryId, offset:skip}) : view;
    const included = current.rows.slice(0,count);
    rows.push(...included);
    result.rows.push(...included);
    count -= included.length;
    skip = 0;
  }
  return {values, total, pageView:{...bounds, rows}};
}

export async function loadView(catalog, options, emit, isCurrent = () => true) {
  const {screen, required = '', query = '', category = '', page = 1, country, channelCategory, grid} = options;
  const active = () => !catalog.controller.signal.aborted && isCurrent();
  const publish = patch => { if (active()) emit(patch); };
  const send = (kind, value) => publish({values:{[kind]:value}});
  if (!active() || screen === 'account' || screen === 'favorites') return;
  const home = screen === 'home';
  if (home && !category && !query) {
    const preview = async kind => {
      const result = await catalog.preview(kind).catch(() => failed);
      publish({values:{[kind]:result, ['preview:' + kind]:result}});
    };
    await Promise.all([preview('movie'), preview('series'),
      catalog.homeLive(view => send('live',view), active).catch(() => send('live',failed))]);
    return;
  }
  if (screen === 'live' && !grid && !query) {
    await catalog.hub(options, result => send('live', result), active).catch(() => send('live',failed));
    return;
  }
  const [kind, group] = home ? category.split(':') : [screen, category.split(':')[1]];
  const categoryId = screen === 'live' ? liveGroupId(channelCategory) : group;
  const remote = async () => {
    if (!kind && home) return combined(catalog, catalog.kinds.map(kind => ({kind})), query, page, active);
    if (screen === 'live' && !validId(categoryId) && country) {
      const {groups} = await catalog.page('live', catalog.kinds.length === 1 ? {limit:12} : {categoryId:'1', limit:60});
      const filters = groups.filter(entry => channelCountry(entry) === country).map(({id}) => ({kind, categoryId:id}));
      if (filters.length) return combined(catalog, filters, query, page, active);
      return {values:{live:{...blank,groups}}, total:0, pageView:{page:1, pages:1, rows:[]}};
    }
    return archive(catalog, {kind, categoryId:validId(categoryId) ? categoryId : '', query, page});
  };
  const missing = home && kind ? required.split(',').filter(name => name !== kind && catalog.kinds.includes(name)) : [];
  await Promise.all([
    remote().then(publish, () => publish({values:Object.fromEntries((kind ? [kind] : catalog.kinds).map(key => [key,failed]))})),
    ...missing.map(async name => send(name, await catalog.page(name, {limit:1}).catch(() => failed))),
  ]);
}
