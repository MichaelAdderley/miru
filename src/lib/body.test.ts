import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EMPTY, forSizing, read, switchUnits, toForm, update, type Form, type Saved } from './body.ts';
import { compareSizes, type Chart } from './fit/index.ts';

// Made-up people only.
const form = (values: Partial<Form>): Form => ({ ...EMPTY, ...values });
const THEN = '2026-12-01T10:00:00.000Z';
const NOW = '2026-12-30T10:00:00.000Z';

test('reads what is filled in, and nothing has to be', () => {
  assert.deepEqual(read(EMPTY, 'metric'), {});
  assert.deepEqual(read(form({ chest: '97,5', waist: ' 80 ' }), 'metric'), { chest: 97.5, waist: 80 });
  assert.deepEqual(read(form({ feet: '5', height: '10.5', weight: '165', inseam: '31' }), 'imperial'), { height: 70.5, weight: 165, inseam: 31 });
  assert.deepEqual(read(form({ feet: '6' }), 'imperial'), { height: 72 });
});

test('says which field to fix', () => {
  assert.equal(read(form({ chest: '39' }), 'metric'), 'Check your chest. It should be between 65 and 170 cm.');
  assert.equal(read(form({ chest: '99' }), 'imperial'), 'Check your chest. It should be between 26 and 66 in.');
  assert.equal(read(form({ waist: '8o' }), 'metric'), 'Check your waist. Use numbers only.');
  for (const height of [{ feet: '5', height: '12' }, { height: '8' }, { feet: 'x' }]) assert.equal(read(form(height), 'imperial'), 'Check your height. Use feet, and inches under 12.');
});

test('switching units converts what is typed, and keeps text that needs fixing', () => {
  assert.deepEqual(switchUnits(form({ feet: '5', height: '10', chest: '39', waist: '8o' }), 'imperial', 'metric'), form({ height: '177.8', chest: '99.1', waist: '8o' }));
  assert.deepEqual(switchUnits(form({ height: '177.8', weight: '75' }), 'metric', 'imperial'), form({ feet: '5', height: '10', weight: '165.3' }));
});

test('a height just under a whole foot never shows 12 inches', () => {
  for (let cm = 135; cm <= 215; cm += 0.1) assert.notEqual(switchUnits(form({ height: cm.toFixed(1) }), 'metric', 'imperial').height, '12');
});

const CHEST: Saved = { area: 'chest', value: 39, unit: 'in', obtained: 'entered', editedAt: THEN };

test('a new number gets today’s date, and an untouched one keeps its own number, units and date', () => {
  const saved = update([CHEST], { chest: 39, waist: 33 }, 'imperial', [], NOW);
  assert.deepEqual(saved, [CHEST, { area: 'waist', value: 33, unit: 'in', obtained: 'entered', editedAt: NOW }]);
  // Looking at it in centimeters isn't a change.
  const shown = read(toForm([CHEST], 'metric'), 'metric') as { chest: number };
  assert.deepEqual([shown.chest, update([CHEST], shown, 'metric', [], NOW)], [99.1, [CHEST]]);
  assert.deepEqual(update([CHEST], { chest: 100 }, 'metric', [], NOW), [{ area: 'chest', value: 100, unit: 'cm', obtained: 'entered', editedAt: NOW }]);
  assert.deepEqual(update([CHEST], {}, 'metric', [], NOW), []); // cleared
});

test('an estimate stays an estimate until the person types their own, even the same number', () => {
  const [estimate] = update([], { chest: 97 }, 'metric', ['chest'], THEN);
  assert.equal(estimate.obtained, 'estimated');
  assert.deepEqual(update([estimate], { chest: 97 }, 'metric', ['chest'], NOW), [estimate]);
  assert.deepEqual(update([estimate], { chest: 97 }, 'metric', [], NOW), [{ ...estimate, obtained: 'entered', editedAt: NOW }]);
});

test('an estimate never decides a size, and height and weight aren’t compared', () => {
  const chart: Chart = {
    type: 'body', unit: 'cm', garment: 'shirt', source: { kind: 'made-up', url: null, checkedOn: '2026-12-30' }, scope: { product: 'tee', market: 'US' }, sizes: ['M'],
    rows: [{ area: 'chest', label: 'Chest', landmark: 'around the chest, under the arms', dimension: 'circumference', values: { M: [94, 100] } }],
  };
  const size = (obtained: Saved['obtained']) => compareSizes({ chart, wearer: forSizing([{ ...CHEST, value: 97, unit: 'cm', obtained }]) });
  assert.deepEqual([size('entered').overall, size('estimated').overall, size('estimated').areas[0].missing], ['suggested', 'insufficient', 'unconfirmed']);
  assert.deepEqual(forSizing([{ area: 'height', value: 177, unit: 'cm', obtained: 'entered', editedAt: NOW }, { area: 'weight', value: 75, unit: 'kg', obtained: 'entered', editedAt: NOW }]), []);
});
