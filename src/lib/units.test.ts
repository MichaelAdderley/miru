import assert from 'node:assert/strict';
import { test } from 'node:test';

import { convert, EMPTY, toBody, toEntry } from './units.ts';

const inches = { feet: '5', height: '7', weight: '150', chest: '38', waist: '32.5', hips: '38' };

test('feet, inches and pounds become centimetres and kilograms', () => {
  assert.deepEqual(toBody(inches, 'imperial'), { height_cm: 170.2, weight_kg: 68, chest_cm: 96.5, waist_cm: 82.6, hips_cm: 96.5 });
  assert.equal((toBody({ ...inches, feet: '6', height: '' }, 'imperial') as { height_cm: number }).height_cm, 182.9);
  assert.equal((toBody({ ...inches, height: '170,5', weight: '70', chest: '95', waist: '80', hips: '97' }, 'metric') as { height_cm: number }).height_cm, 170.5);
});

test('saved numbers come back as they were typed', () => {
  for (const feet of ['5', '6']) for (const height of ['0', '5.5', '11']) {
    const entry = { ...inches, feet, height, weight: '181.5' };
    const body = toBody(entry, 'imperial');
    assert.ok(typeof body !== 'string', String(body));
    assert.deepEqual(toEntry(body, 'imperial'), entry);
  }
});

test('mistakes get a clear message', () => {
  assert.equal(toBody({ ...inches, chest: '' }, 'imperial'), 'Enter your chest.');
  assert.equal(toBody({ ...inches, chest: 'big' }, 'imperial'), 'Enter your chest.');
  assert.equal(toBody({ ...inches, height: '12' }, 'imperial'), 'Inches should be less than 12.');
  assert.equal(toBody({ ...inches, waist: '3' }, 'imperial'), 'Check your waist. It should be between 20 and 66 in.');
});

test('changing units keeps the height and weight typed so far', () => {
  const start = { ...EMPTY, feet: '5', height: '7', weight: '150' };
  assert.deepEqual(convert(start, 'imperial', 'metric'), { ...EMPTY, height: '170.2', weight: '68' });
  assert.deepEqual(convert(convert(start, 'imperial', 'metric'), 'metric', 'imperial'), start);
  assert.deepEqual(convert({ ...start, weight: '' }, 'imperial', 'metric'), EMPTY);
});
