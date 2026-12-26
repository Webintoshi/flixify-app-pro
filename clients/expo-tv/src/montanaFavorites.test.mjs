import assert from 'node:assert/strict';
import test from 'node:test';
import {favoriteLibrary, resolveFavorites} from './montanaFavorites.mjs';
import {createCatalog} from './catalogWork.mjs';

const source = {sourceVersion:'montana-user-main', family:'tam'};
const item = {scope:source.sourceVersion, kind:'live', id:'42', title:'TRT Spor', categoryId:'3'};
function store() {
  const values = new Map();
  return {
    values, getItemAsync:async key => values.get(key),
    setItemAsync:async (key, value) => values.set(key, value),
  };
}

test('local references are bounded, scoped, and never store playback links or credentials', async () => {
  const storage = store();
  const library = favoriteLibrary(source, storage);
  await library.load();
  await library.toggle({...item, url:'https://example.test/signed', token:'secret'});
  assert.deepEqual([...storage.values.values()], ['[["42","3","TRT Spor"]]']);
  assert.deepEqual(await favoriteLibrary({...source,sourceVersion:'montana-user-child'},storage).load(), []);
  assert.deepEqual(await favoriteLibrary({...source,family:'sinema'},storage).load(), []);
  assert.throws(() => library.toggle({...item,scope:'old'}));
  assert.throws(() => library.toggle({...item,title:'https://example.test/signed'}));
  await library.toggle(item);
  await Promise.all(Array.from({length:24}, (_, index) => library.toggle({
    ...item, id:String(100000000000000+index), categoryId:'999999999999999', title:'影'.repeat(40),
  })));
  assert.equal((await library.load()).length, 24);
  assert.ok(Buffer.byteLength([...storage.values.values()][0]) < 2048);
  await assert.rejects(library.toggle(item), /24/);
});

test('current Montana catalog controls family, id and visible categories on demand', async () => {
  const calls = [];
  const catalog = createCatalog({...source, family:'spor', request:async path => {
    calls.push(path);
    return {total:4, categories:[{id:'3'}], items:[
      {...item, title:'TRT Spor HD'}, {...item,id:'21'}, {...item,id:'22',categoryId:'5'}, {...item,id:'23',kind:'movie'},
    ]};
  }});
  const refs = [item, {...item,id:'22',categoryId:'5'}, {...item,kind:'movie',id:'23'}, {...item,id:'99'}];
  assert.equal(calls.length,0);
  let result;
  await resolveFavorites(catalog,refs,true,patch => {result=patch;});
  assert.equal(calls.length,2);
  assert.ok(calls.every(path => path.startsWith('catalog?kind=live') && path.includes('q=TRT%20Spor')));
  assert.deepEqual(result.rows.map(row => [row.id,row.title,row.scope]), [['42','TRT Spor HD',source.sourceVersion]]);
  assert.equal(result.loading,false);
});

test('live mode skips VOD, handles partial errors and ignores cancelled results', async () => {
  let count = 0;
  const catalog = createCatalog({...source,request:async path => {
    count++;
    if (path.includes('fail')) throw Error('private network error');
    return {total:1,categories:[{id:'3'}],items:[item]};
  }});
  let result;
  await resolveFavorites(catalog,[item,{...item,kind:'series'},{...item,title:'fail',id:'5'}],'live',patch => {result=patch;});
  assert.equal(count,2);
  assert.equal(result.rows.length,1);
  assert.ok(result.error && !result.error.includes('private network'));
  const pending = resolveFavorites(catalog,[item],true,() => assert.fail('cancelled'));
  catalog.controller.abort();
  await pending;
});
