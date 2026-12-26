import {fold, kinds} from './catalog.mjs';
import {channelCountries, channelCountry, findChannelText, liveCategoryId} from './liveLineup.mjs';

export const browseKinds = ['live', 'movie', 'series'];
export const allowedKinds = family => family === 'spor' ? ['live'] : family === 'sinema' ? ['movie','series'] : browseKinds;
export const itemKey = item => item.kind + ':' + item.id;
export const groupLabel = name => name.replace(/^[A-ZÇĞİÖŞÜ]{2,3}\s*[:|•-]\s*/, '').replace(/_/g, ' ').trim() || 'Diğer';
export const formatCount = number => number.toLocaleString('tr-TR');
const countryLabels = new Map(channelCountries);
export const countryLabel = id => countryLabels.get(id) || 'Diğer';
export const channelLabel = item => groupLabel(item.category || 'Canlı TV');
export const mediaLabel = item => ({movie:'Film', series:'Dizi', live:'Canlı TV'})[item.kind];
export const pageSize = 36;
export const pageForIndex = index => Math.max(1, Math.floor(index / pageSize) + 1);

// Only use local text matching for the already loaded favorites and shortcuts.
// The Montana server owns full catalog searches, including alternate titles.
export function queryMatcher(query) {
  const term = fold(query.trim());
  if (!term) return () => true;
  const channelTerm = findChannelText(term);
  return item => item.kind === 'live'
    ? !!channelTerm && findChannelText(item.title).includes(channelTerm)
    : fold(item.title).includes(term);
}

export function matchesCategory(item, id) {
  if (!id) return true;
  const [kind, group] = id.split(':');
  return item.kind === kind && (!group || item.categoryId === group);
}

export function catalogChoices(catalogs, kindsInView) {
  const choices = [];
  const groups = [];
  let total = 0;
  for (const kind of kindsInView) {
    const directory = catalogs[kind];
    if (!directory?.groups?.length) continue;
    const count = directory.filtered ? undefined : directory.total ?? directory.rows.length;
    total = count == null || total == null ? undefined : total + count;
    if (kindsInView.length > 1) choices.push({id:kind, title:kinds[kind], count});
    // Menu order and visibility are profile-specific. A paged result does not
    // provide per-group totals, so don't label visible cards as a full count.
    for (const group of directory.groups) groups.push({id:kind + ':' + group.id, title:groupLabel(group.name)});
  }
  return [{id:'',title:'Tümü',count:total}, ...choices, ...groups];
}

export function liveFilters(rows, country, category, includeAll = false, groups = []) {
  const available = new Set();
  const names = new Map();
  for (const group of groups) {
    const region = channelCountry(group);
    available.add(region);
    if (!country || region === country) names.set(liveCategoryId(group.id), groupLabel(group.name));
  }
  const inCountry = [];
  const counts = new Map();
  for (const row of rows) {
    available.add(row.country);
    if (country && row.country !== country) continue;
    inCountry.push(row);
    if (!names.has(row.liveCategory)) names.set(row.liveCategory, channelLabel(row));
    counts.set(row.liveCategory, (counts.get(row.liveCategory) || 0) + 1);
  }
  const countries = [{id:'',title:'Tüm ülkeler'}, ...channelCountries.filter(([id]) => available.has(id)).map(([id,title]) => ({id,title}))];
  const pills = Array.from(names, ([id,title]) => ({id, title, count:groups.length ? undefined : counts.get(id)}));
  if (includeAll && names.size) pills.unshift({id:'all', title:'Tümü'});
  const selected = names.has(category) ? category : includeAll ? 'all' : inCountry[0]?.liveCategory || pills[0]?.id;
  return {countries, pills, selected, rows:selected === 'all' ? inCountry : inCountry.filter(row => row.liveCategory === selected)};
}

export function liveShortcuts(view, category, favorites, recent) {
  const pills = [...view.pills];
  let selected = view.selected;
  let rows = view.rows;
  for (const [id, title, list] of [['favorite', 'Favori kanallar', favorites], ['recent', 'Son izlenenler', recent]]) {
    if (!list.length) continue;
    pills.push({id, title, count:list.length});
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
  return {pages, page, rows:rows.slice((page - 1) * pageSize, page * pageSize)};
}

export function shelf(kind, rows) {
  return {title:kinds[kind], rows:rows.slice(0,14)};
}

export function spotlights(movies, series) {
  const featured = movies.filter(item => item.categoryId === '110' && (item.art || item.backdrop));
  const source = featured.length ? featured : series.length ? series : movies;
  return source.slice(0,8).sort((a,b) => Number(!!b.backdrop) - Number(!!a.backdrop)).slice(0,5);
}

export function matchingFavoriteIds(keys, item) {
  return keys.has(itemKey(item)) ? [item.id] : [];
}
