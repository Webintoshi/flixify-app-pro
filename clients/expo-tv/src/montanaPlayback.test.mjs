import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePlayback,playSelection} from './montanaPlayback.mjs';

const episode = {kind:'episode', id:'98', seriesId:'2', scope:'test'};
const source = {sourceVersion:'test'};
const live = {...episode, kind:'live'};
const stream = {type:'mp4', url:'https://montanaserver-alparslan.com/media?test=1', expiresAt:new Date(Date.now()+50000).toISOString()};
const signal = new AbortController().signal;

test('Montana authorizes the series and exact episode, without credentials in the path', async () => {
  let calls = 0;
  const viewer = {...source, request:async(path, options)=>{
    assert.equal(path, 'play');
    assert.equal(options.signal, signal);
    assert.deepEqual(options.body, {kind:'series',id:'2',episodeId:'98'});
    calls++;
    return stream;
  }};
  for(let i=0;i<2;i++) assert.equal((await resolvePlayback(viewer,episode,signal)).uri,stream.url);
  assert.equal(calls, 2);
  assert.throws(()=>playSelection(source,{...episode,scope:'different'}));
  assert.throws(()=>playSelection(source,{...episode,kind:'series'}));
  assert.deepEqual(playSelection(source,{kind:'movie',id:'7',scope:'test'}),{kind:'movie',id:'7'});
});

test('Montana channel switches use short-lived HTTPS HLS grants only',async()=>{
  const grant = { ...stream,type:'hls' };
  const request = data => resolvePlayback({...source, request:async()=>data},live,signal);
  assert.equal((await request(grant)).live,true);
  for (const invalid of [stream,{}, {...grant,expiresAt:'2001-01-01'}, ...[
    'http://montanaserver-kursad.com/watch','https://montanaserver-kursad.com@invalid.example/url',
    'https://montanaserver-kursad.com.invalid.example/watch','https://invalid.example/watch',
  ].map(url=>({...grant,url}))]) await assert.rejects(request(invalid));
  const abort = new AbortController();
  await assert.rejects(resolvePlayback({...source,request:async()=>{abort.abort();return grant;}},live,abort.signal));
});
