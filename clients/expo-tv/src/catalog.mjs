import {channelCountry, liveCategoryId} from './liveLineup.mjs';

export const kinds = {live:'Canlı TV', movie:'Filmler', series:'Diziler'};
const movieNames = new Map([['110','En Yeni Filmler'], ['130','En Çok İzlenenler'],
  ['42','Sevilen Film Serileri'], ['111','Yüksek Puanlı Filmler']]);
export const fold = value => String(value || '').toLocaleLowerCase('tr').normalize('NFKD')
  .replace(/\p{M}/gu, '').replace(/ı/g, 'i');
export const validId = value => typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value);
const asId = value => (typeof value === 'string' || Number.isSafeInteger(value)) && validId(String(value)) ? String(value) : '';

function text(value, limit = 512) {
  if (typeof value !== 'string' || value.length > limit || /https?:\/\/|data:|<[^>]*>/i.test(value)) return '';
  return value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Public, unsigned artwork only. Playback URLs are resolved separately at play time.
export function artwork(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[?#\\\x00-\x1f\x7f]/.test(value)) return '';
  return /^https:\/\/(?:channel-icons-cdn\.montanaiptv\.app|vod-posters-cdn\.montanaiptv\.app|image\.tmdb\.org|shared\.akamai\.steamstatic\.com)\/.+/i.test(value)
    ? value : '';
}

function metadata(raw) {
  const genres = Array.isArray(raw?.genres) ? raw.genres.slice(0,3).map(value => text(value,80)).filter(Boolean) : [];
  const minutes = raw?.durationMinutes;
  const tags = [...genres];
  if (Number.isFinite(minutes) && minutes > 0) tags.push(Math.round(minutes) + ' dk');
  const plot = text(raw?.overview, 10000);
  return {genres, tags, plot, description: plot};
}

function year(value) {
  return /^(?:18|19|20|21)\d{2}$/.test(String(value)) ? Number(value) : undefined;
}

export function catalogItem(source, kind, raw) {
  const id = asId(raw?.id);
  const categoryId = asId(raw?.categoryId);
  const title = text(raw?.title);
  if (!source?.sourceVersion || !Object.prototype.hasOwnProperty.call(kinds,kind) || raw?.kind !== kind || !id || !categoryId || !title) return null;
  const category = text(raw.category);
  const item = {scope:source.sourceVersion, kind, id, title, category, categoryId, groupIds:[categoryId],
    art:artwork(raw.poster), year:year(raw.year)};
  if (kind === 'live') {
    item.country = channelCountry({id:categoryId, name:category});
    item.liveCategory = liveCategoryId(categoryId);
  } else if (raw.feature) {
    const feature = raw.feature;
    Object.assign(item, metadata(feature), {title:text(feature.title) || title, art:artwork(feature.poster) || item.art,
      backdrop:artwork(feature.backdrop), year:year(feature.year) || item.year});
  }
  return item;
}

export function titleItem(source, detail, raw) {
  if (!detail?.scope || source?.sourceVersion !== detail.scope || !['movie','series'].includes(detail.kind) ||
      raw?.kind !== detail.kind || asId(raw.id) !== detail.id) throw Error('İçerik bilgileri doğrulanamadı.');
  return {...detail, ...metadata(raw), title:text(raw.title) || detail.title, category:text(raw.category) || detail.category,
    art:artwork(raw.poster) || detail.art, backdrop:artwork(raw.backdrop) || detail.backdrop, year:year(raw.year) || detail.year};
}

export function episodes(source, parent, raw) {
  if (parent?.kind !== 'series' || !parent.scope || parent.scope !== source?.sourceVersion ||
      !validId(parent.id) || !Array.isArray(raw?.episodes)) throw Error('Bölüm listesi doğrulanamadı.');
  const seen = new Set();
  const result = [];
  for (const entry of raw.episodes) {
    const id = asId(entry?.id);
    if (!id || seen.has(id) || !Number.isInteger(entry.season) || entry.season < 0 ||
        !Number.isInteger(entry.number) || entry.number < 0) continue;
    seen.add(id);
    const {season, number} = entry;
    const title = (season ? season + '. Sezon' : 'Özel bölümler') + ' · ' + (text(entry.title) || number + '. Bölüm');
    result.push({...parent, kind:'episode', seriesId:parent.id, id, title, season, number});
  }
  return result.sort((a,b) => a.season - b.season || a.number - b.number);
}

function directory(kind, page) {
  if (!Array.isArray(page?.categories) || !Number.isSafeInteger(page?.total) || page.total < 0) {
    throw Error('Katalog yanıtı doğrulanamadı.');
  }
  const groups = [];
  const allowed = new Set();
  for (const group of page.categories) {
    const id = asId(group?.id);
    if (!id || allowed.has(id)) continue;
    allowed.add(id);
    const name = (kind === 'movie' && movieNames.get(id)) || text(group.name) || 'Diğer';
    groups.push({id, name});
  }
  return {groups, allowed, total:page.total, more:!!page.more};
}

export function catalogPage(source, kind, page, categoryId = '') {
  const {allowed, ...view} = directory(kind, page);
  if (!Array.isArray(page.items) || page.items.length > 60) throw Error('Katalog sayfası doğrulanamadı.');
  const seen = new Set();
  const rows = [];
  for (const entry of page.items) {
    const item = catalogItem(source, kind, entry);
    if (!item || !allowed.has(item.categoryId) || seen.has(item.id) || (categoryId && item.categoryId !== categoryId)) continue;
    seen.add(item.id);
    rows.push(item);
  }
  return {...view, rows};
}

export function shelfPage(source, kind, page) {
  const {allowed, ...view} = directory(kind, page);
  if (!Array.isArray(page.shelves) || page.shelves.length > 6) throw Error('Katalog satırları doğrulanamadı.');
  const shelves = [];
  for (const group of page.shelves) {
    const id = asId(group?.id);
    if (!allowed.has(id) || !Array.isArray(group.items)) continue;
    const rows = catalogPage(source, kind, {...page,items:group.items}, id).rows;
    if (rows.length) shelves.push({id, rows});
  }
  const chosen = (kind === 'movie' && shelves.find(row => row.id === '110')) || shelves[0];
  return {...view, rows:chosen?.rows || []};
}
