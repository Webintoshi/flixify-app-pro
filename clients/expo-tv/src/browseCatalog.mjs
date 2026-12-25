import {fold, kinds} from './catalog.mjs';
import {channelCategories, channelCountries, findChannelText} from './liveLineup.mjs';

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

export function queryMatcher(query) {
  const term = fold(query.trim());
  if (!term) return () => true;
  const channelTerm = findChannelText(term);
  return item => {
    const channel = item.kind === 'live';
    if (channel && !channelTerm) return false;
    let name = searchTitles.get(item);
    if (name === undefined) {
      name = channel ? findChannelText(item.title + ' ' + (item.sourceTitle || ''))
        : fold([item.title, ...(item.alternateTitles || [])].join('\n'));
      searchTitles.set(item, name);
    }
    return name.includes(channel ? channelTerm : term);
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
    if (!directory) continue;
    total += directory.rows.length;
    if (kindsInView.length > 1) choices.push({id: kind, title: kinds[kind][0], count: directory.rows.length});
    const countsById = new Map();
    for (const item of directory.rows) {
      for (const id of item.groupIds) countsById.set(id, (countsById.get(id) || 0) + 1);
    }
    for (const group of directory.groups) {
      const count = countsById.get(group.id);
      if (count) groups.push({id: kind + ':' + group.id, title: groupLabel(group.name), count});
    }
  }
  groups.sort((a, b) => a.title.localeCompare(b.title, 'tr', {numeric: true, sensitivity: 'base'}));
  return [{id: '', title: 'Tümü', count: total}, ...choices, ...groups];
}

export function liveFilters(rows, country, category) {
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
  const selected = counts.has(category) ? category : pills[0]?.id;
  return {countries, pills, selected, rows: inCountry.filter(row => row.liveCategory === selected)};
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
