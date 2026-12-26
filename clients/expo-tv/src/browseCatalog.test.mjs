import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogItem} from './catalog.mjs';
import {allowedKinds, catalogChoices, liveFilters, liveShortcuts, matchingFavoriteIds, pageForIndex,
  queryMatcher, shelf, slicePage, spotlights} from './browseCatalog.mjs';
import {liveGroupId, popularChannels} from './liveLineup.mjs';

const groups = [{id:'1',name:'TR | Ulusal'}, {id:'3',name:'TR | Spor'}, {id:'54',name:'DE | Sender'}, {id:'129',name:'Radyo'}];
const live = (id, i) => catalogItem({sourceVersion:'member'}, 'live',
  {kind:'live',id,categoryId:groups[i].id,category:groups[i].name,title:'Kanal ' + id});
const channels = [live('2677',0), live('2980',0), live('3124',1), live('78',2), live('49',3)];

test('subscription and category menu honor the member order even when a page has no matches', () => {
  assert.deepEqual(allowedKinds('tam'),['live','movie','series']);
  assert.deepEqual(allowedKinds('sinema'),['movie','series']);
  assert.deepEqual(allowedKinds('spor'),['live']);
  const choices = catalogChoices({live:{groups,total:220,rows:[]},movie:{error:'failed'}},['live','movie']);
  assert.deepEqual(choices.map(item => item.id),['','live','live:1','live:3','live:54','live:129']);
  assert.equal(choices[0].count,220);
  assert.equal(choices[2].title,'Ulusal');
  assert.equal(choices[2].count,undefined);
});

test('live filters use the whole directory for navigation and only matching loaded channels for display', () => {
  const initial = liveFilters(channels.slice(0,1),'tr','',false,groups);
  assert.deepEqual(initial.countries.map(entry => entry.id),['','tr','de']);
  assert.deepEqual(initial.pills.map(entry => entry.id),['1','3','radio']);
  assert.equal(initial.selected,'1');
  assert.equal(liveGroupId('radio'),'129');
  const grid = liveFilters(channels,'tr','all',true,groups);
  assert.equal(grid.selected,'all');
  assert.equal(grid.rows.length,4);
  assert.deepEqual(liveFilters(channels,'de','',false,groups).rows,[channels[3]]);
});

test('home picks use the web editorial order with no ungranted or mismatched rows', () => {
  assert.deepEqual(popularChannels([{rows:channels}]).map(row => row.id),['2980','2677','3124']);
  assert.deepEqual(popularChannels([{rows:[live('2980',1)]}]),[]);
  const films = [{id:'1',categoryId:'110',art:'poster'}, {id:'2',categoryId:'42',art:'poster'}];
  assert.deepEqual(spotlights(films,[]),[films[0]]);
  assert.equal(shelf('movie',films).title,'Filmler');
});

test('favorites, recent channels and local text searches stay separate from remote filters', () => {
  const base = liveFilters(channels,'tr','1');
  const recent = [channels[2],channels[0]];
  assert.deepEqual(liveShortcuts(base,'recent',[],recent).rows,recent);
  assert.equal(liveShortcuts(base,'favorite',[],recent).selected,'1');
  assert.deepEqual(matchingFavoriteIds(new Set(['live:3124']),channels[2]),['3124']);
  assert.deepEqual(matchingFavoriteIds(new Set(['movie:3124']),channels[2]),[]);
  assert.ok(queryMatcher('ışık')({kind:'movie',title:'IŞIK'}));
  assert.ok(queryMatcher('kanal2677')(channels[0]));
});

test('local favorite pagination clamps to the current result set', () => {
  const rows = Array.from({length:38},(_,i) => i);
  assert.deepEqual(slicePage(rows,4),{pages:2,page:2,rows:[36,37]});
  assert.equal(pageForIndex(36),2);
  assert.equal(pageForIndex(-1),1);
});
