import assert from 'node:assert/strict';
import test from 'node:test';
import {categories, directoryItems} from './catalog.mjs';
import {curateChannels} from './liveLineup.mjs';
import {
  catalogChoices, favoriteKeys, liveFilters, liveShortcuts, matchesCategory, queryMatcher, matchingFavoriteIds, slicePage,
} from './browseCatalog.mjs';

const source = {sourceVersion: 'new-provider', moviePolicy: 'general-audience-only', livePolicy: {excludedIds: ['98']}};

test('catalog categories count playable items and group memberships without duplicating results', () => {
  const groups = categories(source, 'movie', [
    {category_id: '1', category_name: 'TR | Animasyon'},
    {category_id: '2', category_name: 'TR | Aile'},
    {category_id: '3', category_name: 'TR | +18'},
  ]);
  const rows = directoryItems(source, 'movie', groups, [
    {stream_id: '4', name: 'Kış Güneşi', category_id: '1', container_extension: 'mp4'},
    {stream_id: '4', name: 'Kış Güneşi', category_id: '2', container_extension: 'mp4'},
    {stream_id: '5', name: 'Gizli içerik', category_id: '3', container_extension: 'mp4'},
  ]);
  assert.deepEqual(catalogChoices({movie: {groups, rows}}, ['movie']), [
    {id: '', title: 'Tümü', count: 1},
    {id: 'movie:2', title: 'Aile', count: 1},
    {id: 'movie:1', title: 'Animasyon', count: 1},
  ]);
  assert.equal(matchesCategory(rows[0], 'movie:2'), true);
  assert.equal(matchesCategory(rows[0], 'series:2'), false);
  assert.equal(queryMatcher('kis gunesi')(rows[0]), true);
});

test('live country filtering updates categories and preserves the Mac lineup', () => {
  const groups = [
    {id: '1', name: 'TR | Ulusal'}, {id: '2', name: 'TR | Haber'},
    {id: '3', name: 'DE | Sport'},
  ];
  const rows = curateChannels(directoryItems(source, 'live', groups, [
    {stream_id: '7', name: 'TR | ATV', category_id: '1'},
    {stream_id: '6', name: 'TR | TRT 1', category_id: '1'},
    {stream_id: '10', name: 'TR | TRT Haber', category_id: '2'},
    {stream_id: '11', name: 'DE | Sky Sport 1', category_id: '3'},
    {stream_id: '98', name: 'TR | TEST', category_id: '1'},
  ]));
  const national = liveFilters(rows, 'tr', 'national');
  assert.deepEqual(national.rows.map(item => item.title), ['TRT 1', 'ATV']);
  assert.equal(queryMatcher('trt1')(national.rows[0]), true);
  assert.equal(queryMatcher('+++')(national.rows[0]), false);
  const sports = liveFilters(rows, 'de', 'national');
  assert.equal(sports.selected, 'sports');
  assert.deepEqual(sports.pills.map(pill => [pill.title, pill.count]), [['Spor', 1]]);
  assert.deepEqual(sports.countries.map(country => country.id), ['', 'tr', 'de']);
});

test('pagination clamps after a category or query reduces the number of results', () => {
  const rows = Array.from({length: 73}, (_, index) => index + 1);
  assert.deepEqual(slicePage(rows, 2).rows, rows.slice(36, 72));
  assert.deepEqual(slicePage(rows.slice(0, 5), 3), {page: 1, pages: 1, rows: [1, 2, 3, 4, 5]});
});

test('favorites accept current personal references and resolve saved channel variants', () => {
  const keys = favoriteKeys({favorites: [
    {source: 'personal', sourceVersion: 'new-provider', kind: 'live', id: '12'},
    {source: 'personal', sourceVersion: 'old-provider', kind: 'live', id: '6'},
    {source: 'personal', sourceVersion: 'new-provider', kind: 'episode', id: '23', seriesId: '24'},
  ]}, source.sourceVersion);
  assert.deepEqual([...keys], ['live:12']);
  assert.deepEqual(matchingFavoriteIds(keys, {kind: 'live', id: '6', aliases: ['12']}), ['12']);
});

test('localized series share a card, search terms and favorites while unique foreign series stay available', () => {
  const groups = [
    {id: '1', name: 'TR | Netflix Dizi'}, {id: '2', name: 'DE | Netflix Serien'},
  ];
  const entries = [
    {series_id: '10', category_id: '2', name: 'Waldtagebuch [DE]', tmdb: 53, release_date: '2025-02-01'},
    {series_id: '20', category_id: '1', name: 'Orman Günlüğü [TR]', tmdb_id: '53', releaseDate: '2025-02-01'},
    {series_id: '30', category_id: '2', name: 'Berlin am Abend', tmdb: 54},
    {series_id: '40', category_id: '1', name: 'Başka Yapım - 2020'},
    {series_id: '50', category_id: '2', name: 'Başka Yapım [DE] (2020)'},
  ];
  const rows = directoryItems(source, 'series', groups, entries);
  assert.deepEqual(rows.map(item => item.id), ['20', '30', '40']);
  assert.deepEqual(rows.filter(queryMatcher('waldtagebuch')).map(item => item.id), ['20']);
  assert.deepEqual(rows.filter(queryMatcher('orman gunlugu')).map(item => item.id), ['20']);
  assert.deepEqual(matchingFavoriteIds(new Set(['series:10']), rows[0]), ['10']);
  assert.equal(matchesCategory(rows[0], 'series:1'), true);
  assert.equal(matchesCategory(rows[0], 'series:2'), true);
  assert.equal(catalogChoices({series: {groups, rows}}, ['series'])[0].count, 3);
});

test('all channels is independent of the hub category and honors country and entitlement filtering', () => {
  const rows = [
    {id:'8', country:'tr', liveCategory:'national'}, {id:'9', country:'tr', liveCategory:'sports'},
    {id:'10', country:'de', liveCategory:'national'},
  ];
  const all = liveFilters(rows, '', 'all', true);
  assert.deepEqual(all.rows, rows);
  assert.equal(all.pills[0].count, rows.length);
  assert.equal(liveFilters(rows, 'tr', 'all', true).rows.length, 2);
  assert.equal(liveFilters(rows, 'tr', 'sports', true).rows[0].id, '9');
  assert.equal(liveFilters(rows, 'de', 'sports', true).selected, 'all');
  assert.equal(liveFilters(rows, 'tr', 'national').rows.length, 1);
  assert.equal(liveFilters([], '', 'all', true).rows.length, 0);
});

test('live shortcuts keep the last-watched order and disappear when no longer available', () => {
  const rows = [{id:'1', country:'tr', liveCategory:'national'}, {id:'4', country:'tr', liveCategory:'news'}];
  const base = liveFilters(rows, 'tr', 'national');
  assert.deepEqual(liveShortcuts(base, 'recent', [], [...rows].reverse()).rows, [rows[1],rows[0]]);
  assert.equal(liveShortcuts(base, 'favorite', [rows[1]], []).rows[0].id, '4');
  assert.equal(liveShortcuts(base, 'favorite', [], []).selected, 'national');
  assert.equal(base.pills.length, 2);
});
