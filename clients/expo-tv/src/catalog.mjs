import groups from './movieGroups.mjs';
export const origin = 'http://tv.flixify.vip:8080';
export const kinds = {
  movie: ['Filmler', 'get_vod_categories', 'get_vod_streams'],
  live: ['Canlı TV', 'get_live_categories', 'get_live_streams'],
  series: ['Diziler', 'get_series_categories', 'get_series']
};
export const fold = value => String(value || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');
const adult = value => /\b(xxx|adult[s]?|yetiskin(ler)?|erotik)\b|18\+|\+18/.test(fold(value));
const validId = id => /^[1-9]\d{0,14}$/.test(String(id));
const validExt = ext => ['ts','m3u8','mp4','mkv','avi','m4v','mov','webm'].includes(ext);
export function checkSource(s, accountId, now = Date.now()) {
  if (!accountId || s?.accountId !== accountId || s.providerOrigin !== origin || !s.username || !s.password ||
      !/^[\w-]{1,128}$/.test(s.sourceVersion || '') || !(Date.parse(s.expiresAt) > now) ||
      !['general-audience-only','paid-package'].includes(s.moviePolicy) ||
      (s.livePolicy != null && !Array.isArray(s.livePolicy.excludedIds)))
    throw Error('Bu hesap için geçerli yeni sağlayıcı hattı doğrulanamadı.');
  return s;
}
export function categories(s, kind, rows) {
  if (!Array.isArray(rows)) throw Error('Sağlayıcı kategori listesini döndürmedi.');
  return rows.filter(r => {
    if (!validId(r?.category_id) || !r.category_name) return false;
    if (adult(r.category_name) && s.moviePolicy !== 'paid-package') return false;
    if (kind !== 'movie') return true;
    const parts = fold(r.category_name).split('|').map(p => p.trim());
    if (adult(r.category_name)) return parts.length === 1 || parts[0] === 'tr' || adult(parts[0]);
    return parts.length === 2 && parts[0] === 'tr' && groups.includes(parts[1]);
  }).map(r => ({id:String(r.category_id), name:r.category_name}));
}
export function items(s,kind,category,rows) {
  if (!Array.isArray(rows)) throw Error('Sağlayıcı içerik listesini döndürmedi.');
  const excluded = new Set((s.livePolicy?.excludedIds || []).map(String));
  const seen = new Set();
  return rows.flatMap(r => {
    const id = String(r?.series_id ?? r?.stream_id ?? '');
    if (!validId(id) || !r.name || seen.has(id) || String(r.category_id) !== category.id) return [];
    if (s.moviePolicy !== 'paid-package' && (Number(r.is_adult) === 1 || adult(r.name))) return [];
    if (kind === 'live' && excluded.has(id)) return [];
    const ext = String(r.container_extension || (kind === 'live' ? 'ts' : '')).toLowerCase();
    if (kind !== 'series' && !validExt(ext)) return [];
    seen.add(id);
    const art = r.stream_icon || r.cover || '';
    return [{id,kind,ext,title:r.name,category:category.name,description:r.plot || '',scope:s.sourceVersion,
      art:/^https:\/\//i.test(art) || art.startsWith(origin+'/') ? art : ''}];
  });
}
export function episodes(s,parent,raw) {
  if (!raw?.episodes || parent.scope !== s.sourceVersion) throw Error('Bölümler alınamadı.');
  return Object.entries(raw.episodes).flatMap(([season,list]) => (Array.isArray(list)?list:[]).filter(e =>
    validId(e.id) && validExt(e.container_extension) && (s.moviePolicy === 'paid-package' || (!adult(e.title) && Number(e.is_adult)!==1))
  ).map(e => ({...parent,kind:'episode',id:String(e.id),ext:e.container_extension,title:season+'. Sezon · '+(e.title || e.episode_num+'. Bölüm')})));
}
export function media(s,item) {
  if (s.providerOrigin !== origin || !(Date.parse(s.expiresAt)>Date.now()) || s.sourceVersion !== item.scope ||
      !validId(item.id) || !validExt(item.ext) || !['movie','live','episode'].includes(item.kind) ||
      (item.kind === 'live' && s.livePolicy?.excludedIds?.map(String).includes(item.id))) throw Error('Yayın erişimi yeniden doğrulanmalı.');
  return [origin,item.kind === 'episode'?'series':item.kind,encodeURIComponent(s.username),encodeURIComponent(s.password),item.id+'.'+item.ext].join('/');
}
