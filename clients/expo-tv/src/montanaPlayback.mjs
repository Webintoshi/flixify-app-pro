import {validId} from './catalog.mjs';

const streamHost = /^https:\/\/montanaserver-(?:alparslan|kursad)\.com(?::443)?\/[^\s#\\]+$/i;

export function playSelection(source, item) {
  if (!source?.sourceVersion || source.sourceVersion !== item?.scope || !validId(item.id)) {
    throw Error('İçerik bu profile ait değil. Kataloğu yenile.');
  }
  if (item.kind === 'episode' && validId(item.seriesId)) {
    return {kind:'series', id:item.seriesId, episodeId:item.id};
  }
  if (item.kind !== 'movie' && item.kind !== 'live') throw Error('İzlemek için bir bölüm seç.');
  return {kind:item.kind, id:item.id};
}

// Each play or retry requests a new single-item grant. Never persist a signed
// address or infer an episode, container or live channel from its CDN path.
export async function resolvePlayback(source, item, signal) {
  const body = playSelection(source, item);
  const stream = await source.request('play', {body, signal});
  const end = Date.parse(stream?.expiresAt);
  const expiresAt = source.expiresAt ? Math.min(end, Date.parse(source.expiresAt)) : end;
  const live = body.kind === 'live';
  if (signal.aborted) throw Error('İzleme isteği iptal edildi.');
  if (typeof stream?.url !== 'string' || !streamHost.test(stream.url) ||
      !(expiresAt > Date.now()) || !(live ? stream.type === 'hls' : ['mp4','webm'].includes(stream.type))) {
    throw Error('Yayın bağlantısı doğrulanamadı. Tekrar dene.');
  }
  return {uri:stream.url, mediaType:stream.type, live, expiresAt};
}
