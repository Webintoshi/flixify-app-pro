import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

test('the application and TV lists use the same React Native runtime', () => {
  const require = createRequire(import.meta.url);
  const runtimePath = require.resolve('react-native/package.json');
  const fromRuntime = createRequire(runtimePath);
  const listsPath = fromRuntime.resolve('@react-native-tvos/virtualized-lists/package.json');
  const fromLists = createRequire(listsPath);

  assert.equal(require(runtimePath).name, 'react-native-tvos');
  assert.equal(fromLists.resolve('react-native/package.json'), runtimePath);
});
