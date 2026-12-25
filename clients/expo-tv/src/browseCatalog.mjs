import {runCatalog, titleOrder} from './catalogWork.mjs';
import {directorySteps, fold, kinds, vodSearchTitle} from './catalog.mjs';
import {channelCategories, channelCountries, channelSteps, findChannelText} from './liveLineup.mjs';

export const browseKinds = ['live', 'movie', 'series'];
export const itemKey = item => item.kind + ':' + item.id;
export const groupLabel = name => name.replace(/^[A-ZÇĞİÖŞÜ]{2,3}\s*[:|•-]\s*/, '').replace(/_/g, ' ').trim() || 'Diğer';
export const formatCount = number => number.toLocaleString('tr-TR');
const countryLabels = new Map(channelCountries);
const channelLabels = new Map(channelCategories);
export const countryLabel = id => countryLabels.get(id) || 'Diğer';
export const channelLabel = item => channelLabels.get(item.liveCategory) || 'Ulusal';
export const mediaLabel = item => ({movie: 'Film', series: 'Dizi', live: 'Canlı TV'})[item.kind];
const pageSize = 36;
export const pageForIndex = index => Math.max(1, Math.floor(index / pageSize) + 1);

const searchTitles = new WeakMap();
const groupCounts = new WeakMap();

function searchTitle(item) {
  if (item.kind !== 'live') return vodSearchTitle(item);
  let name = searchTitles.get(item);
  if (name === undefined) {
    name = findChannelText(item.title + ' ' + (item.sourceTitle || ''));
    searchTitles.set(item, name);
  }
  return name;
}

function* projectDirectory(source, kind, groups, raw, preview) {
  let rows = yield* directorySteps(source, kind, groups, raw);
  if (preview) return rows.slice(0, 60);
  if (kind === 'live') rows = yield* channelSteps(rows);
  // Precompute search and category counts outside React render. The identity of
  // the immutable result array ties the index to a single provider response.
  const counts = new Map();
  for (let index = 0; index < rows.length; index++) {
    if (index % 64 === 0) yield;
    const item = rows[index];
    searchTitle(item);
    for (const id of item.groupIds) counts.set(id, (counts.get(id) || 0) + 1);
  }
  groupCounts.set(rows, counts);
  return rows;
}

export function prepareDirectory(source, kind, groups, raw, signal, preview = false) {
  return runCatalog(projectDirectory(source, kind, groups, raw, preview), signal);
}

export function queryMatcher(query) {
  const term = fold(query.trim());
  if (!term) return () => true;
  const channelTerm = findChannelText(term);
  return item => {
    const channel = item.kind === 'live';
    if (channel && !channelTerm) return false;
    return searchTitle(item).includes(channel ? channelTerm : term);
  };
}

export function matchesCategory(item, id) {
  if (!id) return true;
  const [kind, group] = id.split(':');
  return item.kind === kind && (!group || item.groupIds.includes(group));
}

export function catalogChoices(catalogs, kindsInView) {
  const choices = [];
  const groups = [];
  let total = 0;
  for (const kind of kindsInView) {
    const directory = catalogs[kind];
    if (!directory?.rows || !directory.groups) continue;
    total += directory.rows.length;
    if (kindsInView.length > 1) choices.push({id: kind, title: kinds[kind][0], count: directory.rows.length});
    const countsById = groupCounts.get(directory.rows) ?? new Map();
    if (!groupCounts.has(directory.rows)) {
      for (const item of directory.rows) {
        for (const id of item.groupIds) countsById.set(id, (countsById.get(id) || 0) + 1);
      }
    }
    for (const group of directory.groups) {
      const count = countsById.get(group.id);
      if (count) groups.push({id: kind + ':' + group.id, title: groupLabel(group.name), count});
    }
  }
  groups.sort((a, b) => titleOrder.compare(a.title, b.title));
  return [{id: '', title: 'Tümü', count: total}, ...choices, ...groups];
}

export function liveFilters(rows, country, category, includeAll = false) {
  const available = new Set();
  const inCountry = [];
  const counts = new Map();
  for (const row of rows) {
    available.add(row.country);
    if (country && row.country !== country) continue;
    inCountry.push(row);
    counts.set(row.liveCategory, (counts.get(row.liveCategory) || 0) + 1);
  }
  const countries = [{id: '', title: 'Tüm ülkeler'}, ...channelCountries.filter(([id]) => available.has(id)).map(([id, title]) => ({id, title}))];
  const pills = channelCategories.filter(([id]) => counts.has(id)).map(([id, title]) => ({id, title, count: counts.get(id)}));
  if (includeAll && inCountry.length) pills.unshift({id: 'all', title: 'Tümü', count: inCountry.length});
  const selected = counts.has(category) ? category : pills[0]?.id;
  return {countries, pills, selected, rows: selected === 'all' ? inCountry : inCountry.filter(row => row.liveCategory === selected)};
}

// Shortcut membership is intersected with the currently allowed, curated
// channels. Keep provider order for favorites and last-watched order for history.
export function liveShortcuts(view, category, favorites, recent) {
  const pills = [...view.pills];
  let selected = view.selected;
  let rows = view.rows;
  for (const [id, title, list] of [['favorite', 'Favori kanallar', favorites], ['recent', 'Son izlenenler', recent]]) {
    if (!list.length) continue;
    pills.push({id, title, count: list.length});
    if (category === id) {
      rows = list;
      selected = id;
    }
  }
  return {...view, pills, selected, rows};
}

export function slicePage(rows, requested) {
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.max(1, Math.min(requested, pages));
  return {pages, page, rows: rows.slice((page - 1) * pageSize, page * pageSize)};
}

export function shelf(kind, rows) {
  const latestYear = rows.reduce((latest, item) => Math.max(latest, item.year || 0), 0);
  const recent = latestYear ? rows.filter(item => item.year === latestYear) : [];
  const useYear = recent.length >= Math.min(rows.length, 5) && recent.length > 0;
  return {title: useYear ? latestYear + ' ' + kinds[kind][0] : kinds[kind][0], rows: (useYear ? recent : rows).slice(0, 14)};
}

export function spotlights(movies, series) {
  const featured = [];
  for (let index = 0; index < 3; index++) {
    if (series[index]) featured.push(series[index]);
    if (movies[index]) featured.push(movies[index]);
  }
  return featured.sort((a, b) => Number(!!b.backdrop) - Number(!!a.backdrop)).slice(0, 5);
}

export function favoriteKeys(raw, scope) {
  if (!Array.isArray(raw?.favorites)) throw Error('Favoriler alınamadı.');
  return new Set(raw.favorites.filter(row =>
    row?.source === 'personal' && row.sourceVersion === scope && browseKinds.includes(row.kind) &&
    typeof row.id === 'string' && /^[1-9]\d{0,14}$/.test(row.id) && row.seriesId === undefined
  ).map(itemKey));
}

export function matchingFavoriteIds(keys, item) {
  return [item.id, ...(item.aliases || [])].filter(id => keys.has(item.kind + ':' + id));
}
