import {finishCatalog} from './catalogWork.mjs';
import groups from './movieGroups.mjs';
export const origin = 'http://tv.flixify.vip:8080';
export const kinds = {
  movie: ['Filmler', 'get_vod_categories', 'get_vod_streams'],
  live: ['Canlı TV', 'get_live_categories', 'get_live_streams'],
  series: ['Diziler', 'get_series_categories', 'get_series']
};
const latinLetters = {Ç:'c', ç:'c', Ğ:'g', ğ:'g', İ:'i', ı:'i', Ö:'o', ö:'o', Ş:'s', ş:'s', Ü:'u', ü:'u'};
export function fold(value) {
  const text = String(value || '');
  // Both dotted and dotless i collapse to i in this search key. Keep the
  // full Turkish locale and Unicode decomposition for all other alphabets.
  if (!/[^\x00-\x7fÇçĞğİıÖöŞşÜü]/.test(text)) {
    return text.replace(/[ÇçĞğİıÖöŞşÜü]/g, letter => latinLetters[letter]).toLowerCase();
  }
  return text.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');
}
const adultMarker = /\b(xxx|adult[s]?|yetiskin(ler)?|erotik)\b|18\+|\+18/;
const adult = value => adultMarker.test(fold(value));
const vodTitles = new WeakMap();
export function vodSearchTitle(item) {
  let value = vodTitles.get(item);
  if (value === undefined) {
    value = fold([item.title, ...(item.alternateTitles || [])].join('\n'));
    vodTitles.set(item, value);
  }
  return value;
}
const validId = id => /^[1-9]\d{0,14}$/.test(String(id));
const validExt = ext => ['ts','m3u8','mp4','mkv','avi','m4v','mov','webm'].includes(ext);
export function checkSource(s, accountId, now = Date.now()) {
  if (!accountId || s?.accountId !== accountId || s.providerOrigin !== origin ||
      typeof s.username !== 'string' || !s.username.trim() || typeof s.password !== 'string' || !s.password.trim() ||
      !/^[\w-]{1,128}$/.test(s.sourceVersion || '') || !(Date.parse(s.expiresAt) > now) ||
      !['general-audience-only','paid-package'].includes(s.moviePolicy) ||
      (s.livePolicy != null && !Array.isArray(s.livePolicy.excludedIds)))
    throw Error('Bu hesap için geçerli yeni sağlayıcı hattı doğrulanamadı.');
  return s;
}
export function categories(s, kind, rows) {
  if (!Array.isArray(rows)) throw Error('Sağlayıcı kategori listesini döndürmedi.');
  return rows.filter(r => {
    if (!validId(r?.category_id) || typeof r.category_name !== 'string' || !r.category_name.trim()) return false;
    if (adult(r.category_name) && s.moviePolicy !== 'paid-package') return false;
    if (kind !== 'movie') return true;
    const parts = fold(r.category_name).split('|').map(p => p.trim());
    if (adult(r.category_name)) return parts.length === 1 || parts[0] === 'tr' || adult(parts[0]);
    return parts.length === 2 && parts[0] === 'tr' && groups.includes(parts[1]);
  }).map(r => ({id:String(r.category_id), name:r.category_name}));
}
export function items(s, kind, category, rows) {
  return directoryItems(s, kind, [category], rows);
}
export function channels(s, groups, rows) {
  return directoryItems(s, 'live', groups, rows);
}

export function artwork(art) {
  return typeof art === 'string' && (/^https:\/\//i.test(art) || art.startsWith(origin + '/')) ? art : '';
}

function releaseYear(row) {
  for (const value of [row.year, row.release_year, row.releaseYear, row.releaseDate, row.release_date]) {
    if (value == null) continue;
    const year = /^(19\d{2}|20\d{2})(?:$|-\d{2}-\d{2}(?:$|T))/.exec(String(value).trim());
    if (year) return Number(year[1]);
  }
}

const turkish = 'tr|tur|turkce|turkish';
const foreign = 'de|deu|ger|deutsch|german|almanca|en|eng|english|ingilizce|fr|fra|french|francais|fransizca|nl|dut|nld|hollandaca|ku|kur|kurdish|kurtce|es|spa|spanish|ispanyolca|ru|rus|russian|rusca';
const subtitle = 'altyazi(?:li)?|alt yazi(?:li)?|sub(?:s|bed|titles?)?|vostfr';
const turkishAudio = new RegExp(`\\b(?:${turkish})\\b`);
const foreignAudio = new RegExp(`\\b(?:${foreign}|orijinal|original)\\b`);
const subtitles = new RegExp(`\\b(?:${subtitle})\\b`);
const audioMarker = `(?:${turkish}|${foreign}) (?:dublaj|dubbed|ses|audio)`;
const subtitleMarker = `(?:(?:${turkish}|${foreign}) )?(?:${subtitle})`;
const languageMarker = `(?:${turkish}|${foreign}|${audioMarker}|${subtitleMarker}|original audio|orijinal (?:ses|dil)|multi|dual)`;
const qualityMarker = "3d|4k|uhd|fhd|hd|2160p|1080p|720p|uncut|extended|director's cut";
const openingTag = new RegExp(`^(?:[\\[(](${languageMarker})[\\])]|(${languageMarker})\\s*[|:•–—-])\\s*`);
const endingTag = new RegExp(`(?:\\s*[\\[(](?:${languageMarker}|${qualityMarker})[\\])]|\\s+[-–—|•:]\\s*(?:${languageMarker}|${qualityMarker})|\\s+(?:${audioMarker}|altyazili|alt yazili))+\\s*$`);
const yearSuffix = /(?:\s*[-–—]\s*|\s*[\[(])((?:19|20)\d{2})[\])]?$/;
const audioFields = ['audio_language', 'audio_languages', 'audio_lang', 'audioLanguage', 'audioLanguages', 'audio_tracks', 'audio'];

function audioLabels(value, depth = 0) {
  if (typeof value === 'string') return fold(value).split(/[,;|/]+/).filter(label => label.trim());
  if (!value || depth >= 4) return [];
  if (Array.isArray(value)) return value.flatMap(label => audioLabels(label, depth + 1));
  if (typeof value === 'object') {
    return ['language', 'language_code', 'lang', 'tags'].flatMap(key => audioLabels(value[key], depth + 1));
  }
  return [];
}

function vodLanguage(row, title, category, markers) {
  const audio = [];
  for (const field of audioFields) {
    if (row[field] != null) for (const label of audioLabels(row[field])) audio.push(label);
  }
  const labels = audio.length ? audio : audioLabels(row.language);
  if (labels.some(label => turkishAudio.test(label) && !subtitles.test(label))) return 3;
  if (labels.some(label => foreignAudio.test(label) || subtitles.test(label))) return 0;
  if (/\b(?:turkce|tr)\s+(?:ses|dublaj)\b/.test(title) || turkishAudio.test(markers) && !subtitles.test(markers)) return 3;
  if (foreignAudio.test(markers) || subtitles.test(markers) ||
      /\b(?:altyazili|alt yazili|turkce alt yazi|orijinal (?:ses|dil)|original audio|almanca (?:ses|dublaj))\b/.test(title)) return 0;
  const groupLanguage = fold(category).match(/^([a-z]{2,3})\s*[|:•–—-]/)?.[1];
  return groupLanguage && turkishAudio.test(groupLanguage) ? 2 : groupLanguage && foreignAudio.test(groupLanguage) ? 0 : 1;
}

function vodEntry(item, row, title) {
  // Match the Mac film catalog: TMDB first, then a title with a year or identical artwork.
  const prefix = openingTag.exec(title);
  const withoutPrefix = title.slice(prefix?.[0].length ?? 0);
  const suffix = endingTag.exec(withoutPrefix);
  const plain = withoutPrefix.slice(0, suffix?.index).trim();
  const yearTag = yearSuffix.exec(plain);
  const withoutYear = plain.slice(0, yearTag?.index).trim();
  const tagBeforeYear = yearTag ? endingTag.exec(withoutYear) : null;
  const yearFromTitle = yearTag?.[1];
  const year = releaseYear(row) ?? (yearFromTitle ? Number(yearFromTitle) : undefined);
  const name = withoutYear.slice(0, tagBeforeYear?.index).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const markers = [prefix?.[1] || prefix?.[2], suffix?.[0], tagBeforeYear?.[0]].filter(Boolean).join(' ');
  const fallback = name && (year ? 'year:' + year + ':' + name : item.art ? 'poster:' + item.art + ':' + name : '');
  const tmdb = [row.tmdb_id, row.tmdb].find(validId);
  const result = {...item, year};
  vodTitles.set(result, title);
  return {
    item: result,
    tmdb: tmdb == null ? '' : String(tmdb),
    fallback,
    language: vodLanguage(row, title, item.category, markers),
  };
}

function compareVod(left, right) {
  return right.language - left.language || Number(!!right.item.art) - Number(!!left.item.art) ||
    Number(left.item.id) - Number(right.item.id);
}

function* curateVod(kind, byStream) {
  let processed = 0;
  const tmdbByFallback = new Map();
  for (const entry of byStream.values()) {
    if (++processed % 128 === 0) yield;
    if (!entry.tmdb || !entry.fallback) continue;
    const previous = tmdbByFallback.get(entry.fallback);
    tmdbByFallback.set(entry.fallback, previous === undefined || previous === entry.tmdb ? entry.tmdb : '');
  }

  const byWork = new Map();
  for (const entry of byStream.values()) {
    if (++processed % 128 === 0) yield;
    const tmdb = entry.tmdb || tmdbByFallback.get(entry.fallback);
    const key = tmdb ? 'tmdb:' + tmdb : entry.fallback || 'stream:' + entry.item.id;
    const group = byWork.get(key);
    if (group) group.push(entry);
    else byWork.set(key, [entry]);
  }

  const output = [];
  for (const group of byWork.values()) {
    if (++processed % 64 === 0) yield;
    if (group.length > 1) group.sort(compareVod);
    const selected = group[0];
    if (kind === 'movie' && selected.language === 0) continue;
    const item = selected.item;
    if (group.length === 1) {
      output.push(item);
      continue;
    }
    const eligible = kind === 'movie' ? group.filter(entry => entry.language > 0) : group;
    const alternatives = group.slice(1);
    output.push({
      ...item,
      groupIds: [...new Set(eligible.flatMap(entry => entry.item.groupIds))],
      aliases: alternatives.map(entry => entry.item.id),
      alternateTitles: [...new Set(alternatives.map(entry => entry.item.title).filter(title => title !== item.title))],
    });
  }
  return output;
}

export function directoryItems(s, kind, groups, rows) {
  return finishCatalog(directorySteps(s, kind, groups, rows));
}

export function* directorySteps(s, kind, groups, rows) {
  if (!Array.isArray(rows)) throw Error('Sağlayıcı içerik listesini döndürmedi.');
  const byCategory = new Map(groups.map(group => [group.id, group]));
  const excluded = new Set((s.livePolicy?.excludedIds || []).map(String));
  const seen = new Map();
  const vod = new Map();
  let processed = 0;
  for (const r of rows) {
    if (++processed % 8 === 0) yield;
    const id = String((kind === 'series' ? r?.series_id : r?.stream_id) ?? '');
    const category = byCategory.get(String(r?.category_id));
    if (!validId(id) || typeof r.name !== 'string' || !r.name.trim() || !category) continue;
    const restrict = s.moviePolicy !== 'paid-package';
    if (restrict && Number(r.is_adult) === 1) continue;
    const foldedName = restrict ? fold(r.name) : undefined;
    if (restrict && adultMarker.test(foldedName)) continue;
    if (kind === 'live' && excluded.has(id)) continue;
    const ext = String(r.container_extension || (kind === 'live' ? 'ts' : '')).toLowerCase();
    if (kind !== 'series' && !validExt(ext)) continue;
    const title = kind === 'live' ? r.name.trim() : r.name.replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, ' ').trim();
    const backdrops = Array.isArray(r.backdrop_path) ? r.backdrop_path : [r.backdrop_path];
    const item = {
      id, kind, ext, title, category: category.name, groupIds: [category.id], scope: s.sourceVersion,
      description: typeof r.plot === 'string' ? r.plot : '',
      art: artwork(r.stream_icon) || artwork(r.cover),
      backdrop: kind !== 'live' ? backdrops.map(artwork).find(Boolean) : undefined,
    };
    if (kind === 'live') {
      const previous = seen.get(id);
      if (!previous) seen.set(id, item);
      else if (!previous.groupIds.includes(category.id)) previous.groupIds.push(category.id);
      continue;
    }

    if (!title || title.length > 512 || /^(?:data:image\/|\/9j\/|ivborw0kggo|r0lgod)/i.test(title) ||
        title.length >= 160 && /^[A-Za-z0-9+/=\s]+$/.test(title)) continue;
    const entry = vodEntry(item, r, title === r.name && foldedName !== undefined ? foldedName : fold(title));
    const former = vod.get(id);
    if (!former) {
      vod.set(id, entry);
      continue;
    }
    const [main, other] = compareVod(entry, former) < 0 ? [entry, former] : [former, entry];
    main.item.groupIds = [...new Set([...main.item.groupIds, ...other.item.groupIds])];
    if (!main.tmdb) main.tmdb = other.tmdb;
    vod.set(id, main);
  }
  if (kind === 'live') return [...seen.values()];
  return yield* curateVod(kind, vod);
}
export function episodes(s,parent,raw) {
  if (!raw?.episodes || parent.scope !== s.sourceVersion) throw Error('Bölümler alınamadı.');
  const seen = new Set();
  const position = value => /^\d+$/.test(String(value)) ? Number(value) : Number.MAX_SAFE_INTEGER;
  return Object.entries(raw.episodes).sort(([a], [b]) => position(a) - position(b)).flatMap(([season, list]) => {
    if (!Array.isArray(list)) return [];
    return list.filter(e => e && validId(e.id) && validExt(e.container_extension) &&
      (s.moviePolicy === 'paid-package' || (!adult(e.title) && Number(e.is_adult) !== 1))
    ).sort((a, b) => position(a.episode_num) - position(b.episode_num)).flatMap(e => {
      const id = String(e.id);
      if (seen.has(id)) return [];
      seen.add(id);
      const name = typeof e.title === 'string' ? e.title.trim() : '';
      const label = /\d+/.test(String(e.episode_num ?? '')) ? e.episode_num + '. Bölüm' : 'Bölüm';
      return [{...parent, kind:'episode', id, ext:e.container_extension, title:season+'. Sezon · '+(name || label)}];
    });
  });
}
export function media(s,item) {
  if (s.providerOrigin !== origin || !(Date.parse(s.expiresAt)>Date.now()) || s.sourceVersion !== item.scope ||
      !validId(item.id) || !validExt(item.ext) || !['movie','live','episode'].includes(item.kind) ||
      (item.kind === 'live' && s.livePolicy?.excludedIds?.map(String).includes(item.id))) throw Error('Yayın erişimi yeniden doğrulanmalı.');
  return [origin,item.kind === 'episode'?'series':item.kind,encodeURIComponent(s.username),encodeURIComponent(s.password),item.id+'.'+item.ext].join('/');
}
