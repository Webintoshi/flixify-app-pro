import test from 'node:test';
import assert from 'node:assert/strict';
import {categories,channels,checkSource,directoryItems,episodes,items,media,origin} from './catalog.mjs';
import {curateChannels} from './liveLineup.mjs';
const s={accountId:'a',sourceVersion:'line',providerOrigin:origin,username:'test',password:'x',expiresAt:new Date(Date.now()+60000).toISOString(),moviePolicy:'general-audience-only',livePolicy:{excludedIds:['2']}};
test('requires the current origin, account, and future expiry',()=>{
  assert.equal(checkSource(s,'a'),s);
  for(const changes of [{providerOrigin:'https://old.invalid'},{expiresAt:'invalid'},{accountId:'b'},{moviePolicy:'other'}])
    assert.throws(()=>checkSource({...s,...changes},'a'));
});
test('general-audience categories follow Mac policy',()=>{
  const rows=['TR | Vizyon Filmler (Yerli)','TR | Unknown','18+'].map((category_name,i)=>({category_id:i+1,category_name}));
  assert.equal(categories(s,'movie',rows).length,1);
});

test('the Mac movie rules select Turkish audio and keep sequels and conflicting identities separate', () => {
  const groups = [
    {id: '1', name: 'TR | Seri Filmler'},
    {id: '2', name: 'TR | HBOMAX FİLM'},
  ];
  const movie = (stream_id, category_id, name, metadata = {}) =>
    ({stream_id, category_id, name, container_extension: 'mp4', ...metadata});
  const name = 'Uzun Yol: Bölüm 2';
  const rows = [
    movie(101, 1, name + ' - 2011'),
    movie(201, 2, name + ' - 2011 [4K]', {audio_tracks: [{tags: {language: 'deu'}}, {language_code: 'tur'}], tmdb_id: 45}),
    movie(102, 2, name + ' [Altyazılı] (2011)'),
    movie(103, 1, 'Ein langer Weg (2011)', {tmdb: '45', audio_language: 'deu'}),
    movie(104, 1, 'Nur Deutsch [DE] (1995)'),
    movie(105, 1, 'Uzun Yol: Bölüm 1 - 2010'),
    movie(106, 1, 'Aynı İsim (2000)'),
    movie(107, 1, 'Aynı İsim (2020)'),
    movie(108, 1, 'Aynı Film (2000)', {tmdb_id: 10}),
    movie(109, 1, 'Aynı Film (2000)', {tmdb_id: 11}),
    movie(110, 1, 'Aynı Film (2000)'),
    movie(111, 1, 'data:image/png;base64,abcd'),
    movie(112, 1, 'Orijinal Sesli Kopya [TR Sub] (2022)'),
  ];
  for (const input of [rows, [...rows].reverse()]) {
    const result = directoryItems(s, 'movie', groups, input);
    assert.deepEqual(result.map(item => item.id).sort(), ['105', '106', '107', '108', '109', '110', '201']);
    const picked = result.find(item => item.id === '201');
    assert.equal(picked.year, 2011);
    assert.deepEqual(picked.groupIds.sort(), ['1', '2']);
    assert.deepEqual(picked.aliases.sort(), ['101', '102', '103']);
    assert.equal(media(s, picked), origin + '/movie/test/x/201.mp4');
  }
});

test('catalog uses matching artwork for untimed titles and keeps ambiguous titles distinct', () => {
  const row = (stream_id, name, stream_icon) => ({stream_id, name, stream_icon, category_id: '1', container_extension: 'mp4'});
  const art = 'https://art.example/poster.jpg';
  const result = items(s, 'movie', {id: '1', name: 'TR | Aile'}, [
    row(1, 'Eski Bahçe [HD]', art),
    row(2, 'Eski Bahçe Türkçe Dublaj', art),
    row(3, 'Yıl Bilinmiyor [HD]', ''),
    row(4, 'Yıl Bilinmiyor [TR]', ''),
    row(5, 'Bilinmeyen (2024) [TR]', 'https://art.example/remake.jpg'),
    row(6, 'Bilinmeyen (1984) [TR]', 'https://art.example/remake.jpg'),
    row(7, 'Tarih - 2024 [TR]', ''),
    row(8, 'Tarih - 2024 [TR]', ''),
  ]);
  assert.deepEqual(result.map(item => item.id), ['2', '3', '4', '5', '6', '7']);
  assert.equal(result[0].aliases[0], '1');
  assert.equal(result[5].aliases[0], '8');
});
test('excluded channels and unrelated rows never reach playback',()=>{
  const raw=[1,2,3].map(stream_id=>({stream_id,name:'channel',category_id:stream_id===3?'9':'1'}));
  const result=items(s,'live',{id:'1'},raw);
  assert.equal(result.length,1);assert.equal(media(s,result[0]),origin+'/live/test/x/1.ts');
  for(const patch of [{id:'2'},{id:'../'},{scope:'stale'}])assert.throws(()=>media(s,{...result[0],...patch}));
});
test('series episodes use the series path and the current source',()=>{
 const [ep]=episodes(s,{scope:'line'},{episodes:{1:[{id:42,title:'Pilot',container_extension:'mkv'}]}});
 assert.equal(media(s,ep),origin+'/series/test/x/42.mkv');
});

test('live channels use the Mac national lineup and select a playable variant', () => {
  const groups = [{id:'10', name:'TR:ULUSAL'}, {id:'20', name:'DE:ULUSAL'}];
  const raw = [
    [11, 10, 'TR • ATV FHD'], [12, 10, 'TR • Star TV RAW'], [13, 10, 'TR • TRT 1 HEVC'],
    [14, 20, 'DE • ATV FHD'], [15, 10, 'TRT 4K'], [16, 10, 'Sifir Panel Bilgilendirme Kanalı'],
    [17, 10, 'TR • TRT 1 HD'], [2, 10, 'TR • TRT 1 FHD'],
  ].map(([stream_id, category_id, name]) => ({stream_id, category_id, name}));
  const lineup = curateChannels(channels(s, groups, raw));
  assert.deepEqual(lineup.map(({id, country, liveCategory}) => [id, country, liveCategory]), [
    ['17', 'tr', 'national'], ['12', 'tr', 'national'], ['11', 'tr', 'national'], ['14', 'de', 'national'],
  ]);
  assert.equal(media(s, lineup[0]), origin+'/live/test/x/17.ts');
});
