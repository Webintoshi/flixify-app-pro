import * as SecureStore from 'expo-secure-store';

const labels = {
  provider: 'Kişisel hat doğrulama',
  catalog: 'Girişten kataloğa',
  row: 'Girişten ilk satıra',
  art: 'Girişten ilk afişe',
  liveData: 'Canlı yayında ilk veri',
  live: 'Canlı yayında ilk kare',
  movieData: 'Filmde ilk veri',
  episodeData: 'Dizi bölümünde ilk veri',
  movie: 'Filmde ilk kare',
  episode: 'Dizi bölümünde ilk kare',
  channelData: 'Kanal geçişinde ilk veri',
  channel: 'Kanal geçişinde ilk kare',
  recovery: 'Donmadan sonraki ilk kare',
  playerOpen: 'Son oynatıcı açılışı',
  playerData: 'Son yayında ilk veri',
  playerTrack: 'Son yayında video izi',
  playerDecode: 'Son yayında ilk çözülen kare',
  playerOutput: 'Son yayında video çıkışı',
  playerFrame: 'Son yayında ekrana gelen ilk kare',
  playerDecoder: 'Son video çözücüsü',
};
const result = {};
const storageKey = 'tv.playback-timings';
let lastSaved = Promise.resolve();
let boot = performance.now();
let playbackId = 0;
let selection;

export function beginLibrary() {
  boot = performance.now();
  selection = undefined;
  for (const key of Object.keys(result)) delete result[key];
}

export function markLibrary(key) {
  if (result[key] == null) {
    result[key] = Math.round(performance.now() - boot);
  }
}

export function beginPlayback(kind, channelChange = false) {
  const id = ++playbackId;
  selection = { id, kind, channelChange, startedAt: performance.now(), displayed: false };
  return id;
}

export function firstData(id) {
  if (selection?.id !== id || selection.receivedAt != null) return;
  selection.receivedAt = Math.round(performance.now() - selection.startedAt);
  const key = selection.channelChange ? 'channelData' : selection.kind + 'Data';
  result[key] = selection.receivedAt;
  persist();
}

export function firstFrame(id) {
  if (selection?.id !== id || selection.displayed) return;
  selection.displayed = true;
  const elapsed = Math.round(performance.now() - selection.startedAt);
  result[selection.channelChange ? 'channel' : selection.kind] = elapsed;
  persist();
}

export function recovered(id, elapsedMs) {
  if (selection?.id === id && Number.isFinite(elapsedMs) && elapsedMs >= 0) {
    result.recovery = Math.round(elapsedMs);
    persist();
  }
}

export function startupStages(id, stages) {
  if (selection?.id !== id) return;
  for (const [name, value] of [
    ['playerOpen', stages.openMs], ['playerData', stages.dataMs], ['playerTrack', stages.trackMs],
    ['playerDecode', stages.decodeMs], ['playerOutput', stages.outputMs], ['playerFrame', stages.frameMs],
  ]) {
    if (Number.isFinite(value) && value >= 0) result[name] = Math.round(value);
    else delete result[name];
  }
  result.playerDecoder = stages.decoder === 'media3' ? 'Media3' : stages.decoder === 'mediacodec' ? 'MediaCodec' : 'VLC';
  persist();
}

function persist() {
  const snapshot = JSON.stringify(result);
  lastSaved = lastSaved.then(() => SecureStore.setItemAsync(storageKey, snapshot)).catch(() => {});
}

export async function readTimes() {
  let values = result;
  let heading = '';
  if (!Object.keys(values).some(key => !['provider', 'catalog', 'row', 'art'].includes(key))) {
    try {
      await lastSaved;
      const previous = JSON.parse(await SecureStore.getItemAsync(storageKey));
      if (previous && Object.keys(previous).length) {
        values = previous;
        heading = 'Önceki test\n\n';
      }
    } catch {}
  }
  return heading + Object.entries(labels)
    .map(([key, label]) => {
      const value = values[key];
      return label + ' · ' + (Number.isFinite(value) ? value + ' ms' : typeof value === 'string' ? value : 'ölçülmedi');
    })
    .join('\n');
}
