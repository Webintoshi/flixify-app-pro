import assert from 'node:assert/strict';
import test from 'node:test';
import {directoryItems, fold} from './catalog.mjs';
import {curateChannels} from './liveLineup.mjs';
import {catalogChoices, prepareDirectory, queryMatcher} from './browseCatalog.mjs';

const source = {sourceVersion: 'fixture', moviePolicy: 'general-audience-only', livePolicy: {excludedIds: ['9']}};
const groups = [{id: '1', name: 'TR | Kanal 10'}, {id: '2', name: 'TR | Kanal 2'}];

test('optimized title folding stays compatible with Turkish search and audience markers', () => {
  const reference = text => text.toLocaleLowerCase('tr').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
  for (const value of ['Iİıi', 'ÇçĞğİıÖöŞşÜü', 'YETİŞKİN 18+', 'I\u0307stanbul', 'Éléphant',
    'Gece / ΝΎΧΤΑ', 'الليل', 'TR | Örnek Yapım 992 (2021) [TR]', 'İpek [DE]']) {
    assert.equal(fold(value), reference(value));
  }
});

test('a failed catalog cannot break other sections or contribute to category counts', async () => {
  const rows = await prepareDirectory(source, 'series', groups, [
    {series_id: 1, category_id: 1, name: 'Yaz'},
    {series_id: 2, category_id: 2, name: 'Kış'},
  ]);
  const failed = {error: 'Bağlantı kesildi'};
  assert.deepEqual(catalogChoices({movie: failed, series: {rows, groups}}, ['movie', 'series']), [
    {id: '', title: 'Tümü', count: 2},
    {id: 'series', title: 'Diziler', count: 2},
    {id: 'series:2', title: 'Kanal 2', count: 1},
    {id: 'series:1', title: 'Kanal 10', count: 1},
  ]);
  assert.deepEqual(catalogChoices({movie: failed}, ['movie']), [{id: '', title: 'Tümü', count: 0}]);
  await assert.rejects(prepareDirectory(source, 'movie', groups, null), /içerik listesini/);
});

test('live projections keep the strongest variant, aliases, access checks and order across batches', async () => {
  const stream = (stream_id, name) => ({stream_id, category_id: '1', name});
  const raw = Array.from({length: 500}, (_, i) => stream(i + 1, 'TR | Örnek ' + (500 - i) + 'X HD'));
  raw.push(stream(501, 'TR | Örnek 500X FHD'), stream(502, 'TR | +18'));
  const rows = await prepareDirectory(source, 'live', groups, raw);
  assert.deepEqual(rows, curateChannels(directoryItems(source, 'live', groups, raw)));
  assert.deepEqual(rows.map(row => row.id).slice(0, 2), ['500', '499']);
  assert.equal(rows.at(-1).id, '501');
  assert.deepEqual(rows.at(-1).aliases, ['1']);
  assert.equal(rows.length, 499);
  assert.equal(rows.some(row => ['9', '502'].includes(row.id)), false);
});

test('large catalogs yield to input, deduplicate across turns and support cancellation before publication', async t => {
  const raw = Array.from({length: 10000}, (_, i) => ({
    stream_id: i + 1, category_id: 1, name: 'Öykü ' + i, tmdb: i + 1, container_extension: 'mp4',
  }));
  raw.push({stream_id: 10001, category_id: 2, name: 'Işık [TR]', tmdb: 1, container_extension: 'mp4'});
  let pulses = 0;
  const timer = setInterval(() => { pulses++; }, 0);
  const start = performance.now();
  const rows = await prepareDirectory(source, 'movie', groups, raw).finally(() => clearInterval(timer));
  t.diagnostic('10000 movies in ' + Math.round(performance.now() - start) + ' ms, input turns: ' + pulses);
  assert.ok(pulses > 0);
  assert.equal(rows.length, 10000);
  assert.equal(rows[0].id, '10001');
  assert.deepEqual(rows.filter(queryMatcher('oyku 0')), [rows[0]]);
  assert.deepEqual(rows.filter(queryMatcher('isik')), [rows[0]]);
  const preview = await prepareDirectory(source, 'movie', groups, raw, undefined, true);
  assert.deepEqual(preview, rows.slice(0, 60));

  const controller = new AbortController();
  const pending = prepareDirectory(source, 'movie', groups, raw, controller.signal);
  controller.abort();
  await assert.rejects(pending, {name: 'AbortError'});
  await assert.rejects(prepareDirectory(source, 'movie', groups, raw, controller.signal), {name: 'AbortError'});
});
