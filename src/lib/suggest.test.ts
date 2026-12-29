import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fill, suggest } from './suggest.ts';
import { EMPTY, toBody } from './units.ts';

const metric = (height: number, weight: number) => ({ ...EMPTY, height: String(height), weight: String(weight) });

test('suggests the survey average for an average person', () => {
  // ANSUR II averages: men 175.6 cm, 85.5 kg; women 162.8 cm, 67.8 kg. Waists are scaled to the narrowest part.
  assert.deepEqual(suggest(metric(175.6, 85.5), 'metric', 'men'), { chest: '106', waist: '91', hips: '102' });
  assert.deepEqual(suggest(metric(162.8, 67.8), 'metric', 'women'), { chest: '95', waist: '77', hips: '102' });
});

test('inches match centimetres, to the nearest half', () => {
  assert.deepEqual(suggest({ ...EMPTY, feet: '5', height: '7', weight: '150' }, 'imperial', 'men'), { chest: '38', waist: '31', hips: '36.5' });
});

test('waits for a real height and weight', () => {
  for (const entry of [EMPTY, metric(175, 7), { ...metric(175, 75), height: '' }, { ...metric(175, 75), weight: 'x' }]) assert.equal(suggest(entry, 'metric', 'men'), null);
});

test('stays quiet where too few people were measured', () => {
  assert.equal(suggest(metric(180, 50), 'metric', 'men'), null);
  assert.equal(suggest(metric(160, 120), 'metric', 'women'), null);
});

test('every suggestion can be saved', () => {
  for (const average of ['men', 'women'] as const)
    for (let height = 140; height <= 210; height += 5)
      for (let weight = 35; weight <= 200; weight += 5) {
        const entry = fill(metric(height, weight), 'metric', average, ['chest', 'waist', 'hips']);
        if (entry.chest) assert.ok(typeof toBody(entry, 'metric') !== 'string', `${average} ${height} ${weight}`);
      }
});

test('typed sizes are never replaced', () => {
  const entry = fill({ ...metric(175, 75), waist: '85' }, 'metric', 'men', ['chest', 'hips']);
  assert.equal(entry.waist, '85');
  assert.notEqual(entry.chest, '');
});
