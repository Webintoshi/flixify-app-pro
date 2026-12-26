import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatalog, loadView} from './catalogWork.mjs';

const groups = [{id:'1', name:'TR | Ulusal'}, {id:'3',name:'TR | Spor'}, {id:'54',name:'DE | Sender'}];

function reply({kind, categoryId = '1', offset = '0', limit = '36'}, total = 1, categories = groups) {
  const items = Array.from({length:Math.min(+limit, Math.max(0,total - offset))}, (_,i) => ({
    kind, categoryId, id:String(+offset + i + 1), title:'Başlık ' + (+offset + i + 1),
    category:categories.find(group => group.id === categoryId)?.name,
  }));
  return {items, categories, total, more:+offset + +limit < total};
}

function setup(respond, family = 'tam') {
  const calls = [];
  const catalog = createCatalog({
    sourceVersion:'montana-member-profile', family,
    async request(path, {signal}) {
      const url = new URL(path,'https://local.invalid/');
      const params = {endpoint:url.pathname.slice(1), ...Object.fromEntries(url.searchParams)};
      calls.push(params);
      assert.equal(signal.aborted,false);
      return respond(params);
    },
  });
  return {catalog,calls};
}

async function read(catalog, options) {
  let snapshot = {values:{}};
  await loadView(catalog,options,patch => {
    snapshot = {...snapshot,...patch,values:{...snapshot.values,...patch.values}};
  });
  return snapshot;
}

test('50,000 movies need one bounded page, not a local scan or a count request', async () => {
  const {catalog,calls} = setup(params => reply(params,50000));
  const snapshot = await read(catalog,{screen:'movie',category:'movie:3',page:4,query:' İstanbul & İzmir '});
  assert.deepEqual(calls,[{endpoint:'catalog',kind:'movie',categoryId:'3',q:'İstanbul & İzmir',offset:'108',limit:'36'}]);
  assert.equal(snapshot.total,50000);
  assert.equal(snapshot.pageView.pages,1389);
  assert.equal(snapshot.pageView.rows.length,36);
  assert.equal(snapshot.pageView.rows[0].id,'109');
  assert.equal(snapshot.pageView.rows.at(-1).id,'144');
});

test('home becomes usable while live is still pending and other previews fail independently',async t => {
  const live = Promise.withResolvers();
  const movie = Promise.withResolvers();
  const {catalog,calls} = setup(params => {
    if (params.kind === 'live') return live.promise;
    if (params.kind === 'series') throw Error('network');
    const body = reply(params,50000);
    return {...body,shelves:[{id:'1',items:body.items}]};
  });
  const patches = [];
  const start = performance.now();
  const done = loadView(catalog,{screen:'home'},patch => {
    patches.push(patch.values);
    if (patch.values.movie) movie.resolve(patch.values.movie);
  });
  const view = await movie.promise;
  t.diagnostic('Synthetic first movie row ' + (performance.now() - start).toFixed(2) + 'ms while live request pending');
  assert.ok(view.rows.length);
  assert.equal(patches.some(values => !!values.live),false);
  assert.equal(calls.length,3);
  assert.deepEqual(calls.map(({endpoint,kind,limit}) => [endpoint,kind,limit]),
    [['shelves','movie','5'],['catalog','series','10'],['catalog','live','60']]);
  live.resolve(reply({kind:'live'},1,[groups[0]]));
  await done;
  assert.ok(patches.some(values => values['preview:series']?.error));
  assert.ok(patches.some(values => values.live?.rows.length));
});

test('cinema and sport profiles never request a disallowed kind and favorites perform no catalog reads', async () => {
  for (const [family, expected] of [['sinema',['movie','series']],['spor',['live']]]) {
    const {catalog,calls} = setup(params => ({...reply(params),shelves:[{id:'1',items:reply(params).items}]}), family);
    await read(catalog,{screen:'favorites',required:'live,movie,series'});
    assert.equal(calls.length,0);
    await read(catalog,{screen:'home'});
    assert.deepEqual(calls.map(item => item.kind),expected);
  }
});

test('live hub appends only fresh channels in server order, grid uses independent remote pages', async () => {
  const {catalog,calls} = setup(params => {
    const raw = reply(params,63);
    if (params.offset === '60') raw.items[0].id = '60';
    return raw;
  });
  const updates = [];
  await loadView(catalog,{screen:'live',channelCategory:'3'},patch => updates.push(patch.values.live.rows));
  assert.deepEqual(updates.map(rows => rows.length),[60,62]);
  assert.deepEqual(updates[1].slice(-3).map(item => item.id),['60','62','63']);
  const grid = await read(catalog,{screen:'live',grid:true,channelCategory:'all',page:2});
  assert.equal(grid.pageView.rows[0].id,'37');
  assert.equal(grid.total,63);
  assert.deepEqual(calls.map(call => [call.categoryId, call.limit, call.offset]),
    [['3','60','0'],['3','60','60'],[undefined,'36','36']]);
});

test('live hub fallback follows granted groups when the default is missing', async () => {
  const {catalog,calls} = setup(params => reply(params,params.categoryId === '1' ? 0 : 5,[groups[2]]));
  const snapshot = await read(catalog,{screen:'live'});
  assert.equal(snapshot.values.live.rows[0].country,'de');
  assert.deepEqual(calls.map(call => call.categoryId),['1','54']);
});

test('global search stitches server results by offset across kinds even with alternate titles', async () => {
  const counts = {live:5, movie:50, series:30};
  const {catalog,calls} = setup(params => reply(params,counts[params.kind]));
  const search = {screen:'home',query:'alternative name'};
  const first = await read(catalog,search);
  assert.equal(first.total,85);
  assert.equal(first.pageView.pages,3);
  assert.equal(first.values.live.rows.length,5);
  assert.equal(first.values.movie.rows.length,31);
  const second = await read(catalog,{...search,page:2});
  assert.equal(second.values.movie.rows[0].id,'32');
  assert.equal(second.values.movie.rows.length,19);
  assert.equal(second.values.series.rows.length,17);
  assert.equal(calls.length,4);
  assert.ok(calls.every(call => call.q === search.query));
});

test('cache joins concurrent requests, retries failed pages and cannot cross a profile change', async () => {
  let reject = true;
  const {catalog,calls} = setup(params => {
    if (reject) throw Error('temporary');
    return reply(params);
  });
  const failed = await read(catalog,{screen:'movie'});
  assert.ok(failed.values.movie.error);
  reject = false;
  await Promise.all([catalog.page('movie'),catalog.page('movie')]);
  assert.equal(calls.length,2);
  catalog.controller.abort();
  await assert.rejects(catalog.page('movie'));
  const next = setup(params => reply(params));
  await next.catalog.page('movie');
  assert.equal(next.calls.length,1);
});

test('leaving the screen cancels progressive work and suppresses late page publication', async () => {
  const {catalog,calls} = setup(params => reply(params,10000));
  let active = true;
  await loadView(catalog,{screen:'live'},() => { active = false; }, () => active);
  assert.equal(calls.length,1);
  let updates = 0;
  const pending = loadView(catalog,{screen:'movie'},() => { updates++; });
  catalog.controller.abort();
  await pending;
  assert.equal(updates,0);
});

test('sports-only hub follows the first permitted group and reuses the home response', async () => {
  const {catalog,calls} = setup(params => reply({...params, categoryId:'3'}, 4,[groups[1]]),'spor');
  await read(catalog,{screen:'home'});
  const hub = await read(catalog,{screen:'live'});
  assert.ok(hub.values.live.rows.every(item => item.categoryId === '3'));
  assert.deepEqual(calls.map(call => [call.kind, call.categoryId,call.limit]),[['live',undefined,'12'],['live','3','60']]);
});

test('channel group order and country-filtered pages respect the profile directory', async () => {
  const {catalog} = setup(params => reply(params,42,[groups[1],groups[0],groups[2]]));
  const hub = await read(catalog,{screen:'live'});
  assert.equal(hub.values.live.rows[0].categoryId,'3');
  const grid = await read(catalog,{screen:'live',grid:true,country:'tr',channelCategory:'all',page:2});
  assert.equal(grid.total,84);
  assert.equal(grid.pageView.rows[0].categoryId,'3');
  assert.equal(grid.pageView.rows[6].categoryId,'1');
  assert.ok(grid.pageView.rows.every(row => row.country === 'tr'));
});

test('live local shortcuts keep category controls without scanning additional pages',async () => {
  const {catalog,calls} = setup(params => reply(params,10000));
  const snapshot = await read(catalog,{screen:'live',channelCategory:'favorite'});
  assert.equal(snapshot.values.live.groups.length,groups.length);
  assert.equal(calls.length,1);
});
