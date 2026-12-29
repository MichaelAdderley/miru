import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assemble } from './layers.ts';

const file = (slot: string, from: string, ...names: string[]) => ({ slot, pieces: new Map(names.map((name) => [name, `${from}/${name}`])) });
const body = file('body', 'body', 'body', 'shirt');
const tee = file('shirt', 'tee', 'shirt');
const jeans = file('pants', 'jeans', 'body', 'pants-in', 'pants-out', 'shirt-in', 'shirt-out');
const jacket = file('jacket', 'coat', 'jacket-closed', 'jacket-open');
const look = (files: (typeof body)[], tucked = false, open = false, standard = false) => Object.fromEntries(assemble(files, { tucked, open, standard }).map(({ slot, shape, cloth }) => [slot, [shape, cloth]]));

test('a body alone wears its plain T-shirt, and a real one replaces it', () => {
  assert.deepEqual(look([body]), { body: ['body/body', 'body/body'], shirt: ['body/shirt', 'body/shirt'] });
  assert.deepEqual(look([body, tee]), { body: ['body/body', 'body/body'], shirt: ['tee/shirt', 'tee/shirt'] });
});

test('pants change the shape of the shirt and body, but not their cloth', () => {
  // The order the files arrive in makes no difference.
  for (const files of [[body, tee, jeans], [jeans, tee, body]]) {
    assert.deepEqual(look(files), { body: ['jeans/body', 'body/body'], shirt: ['jeans/shirt-out', 'tee/shirt'], pants: ['jeans/pants-out', 'jeans/pants-in'] });
    assert.deepEqual(look(files, true), { body: ['jeans/body', 'body/body'], shirt: ['jeans/shirt-in', 'tee/shirt'], pants: ['jeans/pants-in', 'jeans/pants-in'] });
  }
  assert.deepEqual(look([body, jeans], true).shirt, ['jeans/shirt-in', 'body/shirt']);
});

test('shoes bring their own feet, and switch between the photo and the standard shape', () => {
  const boots = file('shoes', 'boots', 'shoes-photo', 'feet-photo', 'shoes-standard', 'feet-standard');
  const plain = file('shoes', 'plain', 'shoes-standard', 'feet-standard');
  const under = look([body, tee, jeans]);
  assert.deepEqual(look([boots, body, tee, jeans]), { ...under, shoes: ['boots/shoes-photo', 'boots/shoes-photo'], feet: ['boots/feet-photo', 'boots/feet-photo'] });
  assert.deepEqual(look([body, boots], false, false, true).shoes, ['boots/shoes-standard', 'boots/shoes-standard']);
  assert.deepEqual(look([body, plain]).feet, ['plain/feet-standard', 'plain/feet-standard']); // nothing to switch to
});

test('a jacket opens and closes without changing what is under it', () => {
  const files = [jacket, body, tee, jeans];
  assert.deepEqual(look(files).jacket, ['coat/jacket-closed', 'coat/jacket-closed']);
  assert.deepEqual(look(files, true, true), { ...look([body, tee, jeans], true), jacket: ['coat/jacket-open', 'coat/jacket-closed'] });
  assert.deepEqual(look([body, jacket]).shirt, ['body/shirt', 'body/shirt']); // the plain T-shirt stays on
});
