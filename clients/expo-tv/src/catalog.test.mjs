import test from 'node:test';
import assert from 'node:assert/strict';
import {artwork, catalogItem, catalogPage, episodes, shelfPage, titleItem} from './catalog.mjs';

const source = {sourceVersion:'montana-test-profile'};
const categories = [{id:'45',name:'Klasikler'}, {id:'110',name:'Yeni'}];
const art = 'https://vod-posters-cdn.montanaiptv.app/posters/a.jpg';
const movie = {kind:'movie', id:'88', title:'Bir film', categoryId:'110', category:'Yeni', poster:art, year:'2022'};
const card = catalogItem(source, 'movie', movie);

test('Montana rows preserve the server order, authorized categories and distinct identifiers', () => {
  const page = catalogPage(source,'movie',{categories, total:6400, more:true,
    items:[movie, {...movie, id:'17',categoryId:'45'}, movie, {...movie,id:'32',categoryId:'501'},
      {...movie,kind:'series'}, {...movie, id:'-4'}, {...movie, title:'<b>X</b>'}]});
  assert.deepEqual(page.groups, [categories[0], {id:'110', name:'En Yeni Filmler'}]);
  assert.deepEqual(page.rows.map(x => x.id), ['88','17']);
  assert.equal(page.total,6400);
  assert.equal(page.rows[0].scope,source.sourceVersion);
  assert.equal(card.year,2022);
  assert.equal(card.art,art);
  assert.deepEqual(catalogPage(source,'movie',{categories, total:1, items:[movie]},'45').rows,[]);
  assert.deepEqual(catalogPage(source,'movie',{categories:[], total:1, items:[movie]}).rows,[]);
});

test('malformed responses and untrusted media data never produce playable URLs', () => {
  for (const raw of [{}, {categories, total:1, items:null}, {categories, total:61, items:Array(61).fill(movie)}]) {
    assert.throws(() => catalogPage(source,'movie',raw));
  }
  assert.equal(catalogItem({}, 'movie', movie),null);
  const item = catalogItem(source,'movie',{...movie, extension:'mp4', url:'https://example.org/play', token:'example'});
  assert.deepEqual(item,card);
  for (const url of [art + '?signature=1', 'https://image.tmdb.org.evil.org/1', 'https://viewer@image.tmdb.org/1',
    'http://image.tmdb.org/1', '/izle/posters/1', 'https://example.org/1']) assert.equal(artwork(url),'');
  assert.equal(artwork('https://image.tmdb.org/t/p/w500/1'),'https://image.tmdb.org/t/p/w500/1');
});

test('shelves follow the permitted latest movie row and fall back to the first permitted row', () => {
  const older = {...movie,categoryId:'45',id:'1'};
  const body = {categories, total:3500, shelves:[{id:'45',items:[older]},{id:'110',items:[movie]}]};
  assert.deepEqual(shelfPage(source,'movie',body).rows,[card]);
  const restricted = shelfPage(source,'movie',{...body, categories:[categories[0]]});
  assert.deepEqual(restricted.rows.map(item => item.id),['1']);
});

test('title metadata enriches only the matching profile and item', () => {
  const raw = {id:'88',kind:'movie',title:'Başlık',overview:'Bir gün',genres:['Dram','Tarih'],durationMinutes:95,
    backdrop:'https://image.tmdb.org/t/p/w780/1',poster:'https://example.org/untrusted'};
  const detailed = titleItem(source,card,raw);
  assert.equal(detailed.plot,'Bir gün');
  assert.equal(detailed.art,art);
  assert.equal(detailed.backdrop,raw.backdrop);
  assert.deepEqual(detailed.tags,['Dram','Tarih','95 dk']);
  assert.throws(() => titleItem(source,card,{...raw, id:'10'}));
  assert.throws(() => titleItem({sourceVersion:'new'},card,raw));
});

test('series paths use the parent and episode ids with scoped, ordered chapters', () => {
  const series = {...card,kind:'series'};
  const raw = {episodes:[{id:'12',season:2,number:1}, {id:'1',season:0,number:3,title:'Özel'},
    {id:'4',season:1,number:5}, {id:'4',season:2,number:0}, {id:'1/2',season:0,number:1}]};
  const rows = episodes(source,series,raw);
  assert.deepEqual(rows.map(item => item.id),['1','4','12']);
  assert.ok(rows.every(item => item.kind === 'episode' && item.seriesId === series.id && item.scope === series.scope));
  assert.deepEqual(episodes(source,series,{episodes:[]}),[]);
  assert.throws(() => episodes(source,card,raw));
  assert.throws(() => episodes({sourceVersion:'new'},series,raw));
});
