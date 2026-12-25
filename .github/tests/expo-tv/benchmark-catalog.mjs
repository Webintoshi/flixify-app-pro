// Copied into the emulator-only app next to src/ by android-tv-recovery.yml.
import {directoryItems} from './baseline/catalog.mjs';
import {curateChannels} from './baseline/liveLineup.mjs';
import {prepareDirectory} from './src/browseCatalog.mjs';

const source = {sourceVersion: 'synthetic', moviePolicy: 'general-audience-only'};
const wait = () => new Promise(resolve => setTimeout(resolve, 0));

async function compare(kind, count) {
  const live = kind === 'live';
  const groups = [{id: '1', name: live ? 'TR | Ulusal' : 'TR | Animasyon'}];
  const records = Array.from({length: count}, (_, i) => ({
    stream_id: i + 1, category_id: '1', container_extension: live ? 'ts' : 'mp4',
    name: live ? 'TR | Örnek Kanal K' + String(i + 1).padStart(5, '0') + ' FHD'
      : 'Örnek Yapım ' + (i + 1) + ' (' + (2001 + i % 25) + ') [TR]',
  }));
  await wait();
  const start = performance.now();
  const before = directoryItems(source, kind, groups, records);
  const original = live ? curateChannels(before) : before;
  const oldMs = performance.now() - start;
  await wait();
  let maxGap = 0, turns = 0, timer;
  const begin = performance.now();
  let previous = begin;
  function sample() {
    const now = performance.now();
    maxGap = Math.max(maxGap, now - previous);
    previous = now;
  }
  const pulse = () => {
    sample();
    turns++;
    timer = setTimeout(pulse, 0);
  };
  timer = setTimeout(pulse, 0);
  const rows = await prepareDirectory(source, kind, groups, records).finally(() => clearTimeout(timer));
  sample();
  const total = previous - begin;
  if (rows.length !== original.length || rows.some((item, i) => item.id !== original[i].id)) {
    throw Error('Catalog order changed in ' + kind);
  }
  console.info('TV catalog benchmark ' + JSON.stringify({
    kind, count, oldMs: Math.round(oldMs), totalMs: Math.round(total), turns, maxGapMs: Math.ceil(maxGap),
  }));
  if (turns === 0) throw Error('No event loop turn in ' + kind);
}

export async function benchmark() {
  await compare('movie', 19759);
  await compare('live', 4361);
  console.info('TV catalog benchmark complete');
}
