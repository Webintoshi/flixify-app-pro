import test from 'node:test';
import assert from 'node:assert/strict';
import {createViewer, readContext, tvEndpoint} from './montanaSession.mjs';

const profile = {id: 'main', name: 'Ana profil', isChild:false, locked:false};
const context = {profile, family:'tam', locked:false};
const protectedProfile = {...profile, locked:true};
const grant = 'b'.repeat(64);

async function setup(replies, saved = null) {
  let session = {user:{id:'test'}, accessToken:'sample'};
  const client = {calls:[], writes:[], renewals:0, locks:0, controller:new AbortController()};
  client.viewer = await createViewer({
    current: () => session,
    renew: async () => {
      client.renewals++;
      session = {...session, accessToken:'fresh'};
      return session;
    },
    signal: client.controller.signal,
    loadGrant: async () => saved,
    saveGrant: async value => client.writes.push(value),
    onLocked: () => client.locks++,
    transport: async (url, init, _label, signal, capture) => {
      client.calls.push({url, ...init});
      const next = replies.shift();
      if (typeof next === 'function') return next(signal);
      if (next.error) throw Object.assign(Error('request'), next.error);
      capture?.({headers:new Headers(next.view ? {'X-Flixify-View':next.view} : {})});
      return next.data;
    },
  });
  return client;
}

test('unlocked member opens through a single context request and uses native Montana routes', async () => {
  const c = await setup([{data:context},{data:{items:[]}},{data:{type:'hls'}}]);
  const source = c.viewer.source(await c.viewer.context());
  assert.equal(c.calls.length, 1);
  assert.equal(source.sourceVersion, 'montana-test-main');
  assert.equal(source.expiresAt, null);
  await source.request('catalog?kind=movie&limit=12');
  await source.request('play', {body:{kind:'live', id:'4'}});
  assert.deepEqual(c.calls.map(r=>r.url), ['member/context','catalog?kind=movie&limit=12','play'].map(p=>tvEndpoint+p));
  assert.equal(c.calls[2].method, 'POST');
  assert.equal(c.calls[2].body, '{"kind":"live","id":"4"}');
  for (const {url,headers,credentials} of c.calls) {
    assert.equal(headers.Authorization, 'Bearer sample');
    assert.equal(headers['X-Flixify-Client-Runtime'], 'android_tv');
    assert.equal(credentials,'omit');
    assert.equal(url.includes('sample'),false);
    assert.equal(Object.keys(headers).some(h=>/^(origin|sec-fetch-site|cookie)$/i.test(h)),false);
  }
  await assert.rejects(source.request('https://invalid.example/'));
  await assert.rejects(source.request('../catalog'));
  assert.equal(c.calls.length,3);
});

test('PIN selection accepts the server grant only, survives refresh, and logs out the selected device', async () => {
  const expires = Date.now()+60000;
  const c = await setup([
    {data:{locked:true}},
    {data:{locked:true,profiles:[protectedProfile]}},
    {error:{status:403,code:'wrong_pin'}},
    {view:grant,data:{locked:false, activeProfileId:'main'}},
    {data:{...context, profile:protectedProfile, expires}},
    {error:{status:401}}, {data:{items:[]}}, {data:{ok:true}},
  ], {accountId:'different',value:grant});
  assert.deepEqual(await c.viewer.context(), {locked:true});
  assert.equal(c.calls[0].headers['X-Flixify-View'],undefined);
  const {profiles} = await c.viewer.profiles();
  await assert.rejects(c.viewer.select(profiles[0],'9876'), {code:'wrong_pin'});
  assert.deepEqual(c.writes,[]);
  const source = c.viewer.source(await c.viewer.select(profiles[0],'1234'));
  assert.equal(Date.parse(source.expiresAt), expires);
  assert.deepEqual(c.writes,[{accountId:'test',value:grant}]);
  await source.request('shelves?kind=movie');
  assert.equal(c.renewals,1);
  assert.equal(c.calls[6].headers.Authorization,'Bearer fresh');
  await c.viewer.lock();
  for (const call of c.calls.slice(4)) assert.equal(call.headers['X-Flixify-View'],grant);
  assert.deepEqual(JSON.parse(c.calls.at(-1).body), {action:'lock'});
});

test('rejects missing membership, expired PIN grants and unverifiable profile changes', async () => {
  for (const family of [null,'unknown',undefined]) assert.throws(()=>readContext({...context,family}));
  for (const family of ['tam','sinema','spor']) assert.equal(readContext({...context,family}).family,family);
  assert.throws(()=>readContext({...context,profile:protectedProfile,expires:1}));
  assert.throws(()=>readContext({...context,profile:protectedProfile}));
  assert.throws(()=>readContext({...context,profile:null}));
  const c = await setup([
    {data:{activeProfileId:'main',locked:false}},
    {view:grant,data:{activeProfileId:'different',locked:false}},
    {data:{locked:true}, view:'clear'},
  ], {accountId:'test',value:grant});
  await assert.rejects(c.viewer.select(protectedProfile,'1234'));
  await assert.rejects(c.viewer.select(protectedProfile,'1234'));
  assert.deepEqual(c.writes,[]);
  await c.viewer.context();
  assert.deepEqual(c.writes,[null]);
});

test('timed-out membership request keeps authentication; logout cancels in-flight catalog responses',async () => {
  const c = await setup([
    {error:{status:503}}, {data:context},
    signal=>new Promise(resolve=>signal.addEventListener('abort',()=>resolve({items:['stale']}))),
  ]);
  await assert.rejects(c.viewer.context(),{status:503});
  const source = c.viewer.source(await c.viewer.context());
  const pending = source.request('catalog?kind=live');
  c.controller.abort();
  await assert.rejects(pending,/iptal/);
  await assert.rejects(source.request('catalog?kind=live'),/iptal/);
  assert.equal(c.renewals,0);
  assert.equal(c.calls.length,3);
  assert.deepEqual(c.writes,[]);
});
