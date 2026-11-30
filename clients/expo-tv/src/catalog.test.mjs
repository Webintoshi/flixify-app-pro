import test from 'node:test';
import assert from 'node:assert/strict';
import {categories,checkSource,episodes,items,media,origin} from './catalog.mjs';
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
