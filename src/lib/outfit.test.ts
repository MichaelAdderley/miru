import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { compareSizes, findChart, type Chart, type Measurement } from './fit/index.ts';
import { backNote, fidelity, garmentChart, outcome, savedSize, spoken, type Item } from './outfit.ts';

const folder = new URL('../../assets/fixtures/', import.meta.url);
const outfit = JSON.parse(readFileSync(new URL('outfit.json', folder), 'utf8')) as { shirt: Item; pants: Item; wearer: Measurement[]; bodyCharts: Chart[] };
const body = findChart(outfit.bodyCharts, 'body', { product: outfit.shirt.id, market: outfit.shirt.market, colorway: outfit.shirt.colorway });
const wearer = outfit.wearer;

test('the fixture has one shirt in M and L, and one pair of pants', () => {
  assert.deepEqual(outfit.shirt.sizes.map(({ label }) => label), ['M', 'L']);
  assert.equal(outfit.pants.sizes.length, 1);
});

test('every fixture size has its 3D files and a number for every point', () => {
  assert.ok(existsSync(new URL('avatar.usdz', folder)));
  for (const item of [outfit.shirt, outfit.pants])
    for (const { file, measurements } of item.sizes) {
      assert.ok(existsSync(new URL(`${file}.usdz`, folder)), file);
      assert.deepEqual(Object.keys(measurements), Object.keys(item.points));
    }
});

test('made-up numbers never carry a shop link', () => {
  for (const item of [outfit.shirt, outfit.pants]) if (item.source.kind === 'made-up') assert.equal(item.link, null);
  for (const { source } of outfit.bodyCharts) if (source.kind === 'made-up') assert.equal(source.url, null);
});

test('every garment says how far its 3D shape can be trusted', () => {
  assert.deepEqual(fidelity({ model: 'verified', back: 'verified' }), ['Garment model']);
  assert.deepEqual(fidelity({ model: 'verified', back: 'approximate' }), ['Garment model', 'Approximate back']); // a good front doesn't hide it
  assert.deepEqual(fidelity({ model: 'approximate', back: 'approximate' }), ['Approximate garment', 'Approximate back']);
  assert.deepEqual(fidelity({ model: 'photo', back: 'approximate' }), ['Photo reference only']);
  // Nothing made up may pass for a checked model.
  for (const { source, model, back } of [outfit.shirt, outfit.pants]) if (source.kind === 'made-up') assert.deepEqual([model, back], ['approximate', 'approximate']);
});

test('the 3D view names the backs that are approximate', () => {
  const [shirt, pants] = [outfit.shirt, outfit.pants];
  assert.equal(backNote([shirt, pants]), 'Backs are approximate');
  assert.equal(backNote([{ ...shirt, back: 'verified' }, pants]), 'Approximate back: Sample pants');
  assert.equal(backNote([{ ...shirt, model: 'photo' }, { ...pants, back: 'verified' }]), null);
});

test('a saved size comes back only for the same product', () => {
  const { shirt } = outfit;
  assert.equal(savedSize(shirt, { product: 'sample-shirt', size: 'L' }), 'L');
  for (const saved of [undefined, { product: 'other', size: 'L' }, { product: 'sample-shirt', size: 'XXL' }]) assert.equal(savedSize(shirt, saved), 'M');
});

test('a measurement that wasn’t compared is not called missing from the chart', () => {
  const [chest] = compareSizes({ chart: body, wearer: wearer.map((one) => ({ ...one, confirmed: false })) }).areas;
  assert.deepEqual([outcome(chest), chest.user], ['Not compared', '99 cm (estimate)']);
});

test('the fixture’s body chart is a tie, which only a preference breaks', () => {
  const [none, closer, roomier] = ([null, 'closer', 'roomier'] as const).map((preference) => compareSizes({ chart: body, wearer, preference }));
  assert.deepEqual([none.headline, none.sizes], ['Between sizes', ['M', 'L']]);
  assert.deepEqual([closer.headline, closer.sizes, roomier.sizes], ['Suggested size', ['M'], ['L']]);
  assert.equal(none.basis, 'Based on a made-up size chart.'); // never "retailer"
});

test('the fixture’s garment measurements show room, and never pick a size', () => {
  const { overall, areas } = compareSizes({ chart: garmentChart(outfit.shirt, 'shirt'), wearer });
  assert.equal(overall, 'insufficient');
  assert.deepEqual(areas.map(({ room }) => room?.map(({ value }) => value)), [[9, 17], undefined]);
  assert.deepEqual(areas.map(outcome), [null, null]);
  assert.equal(areas[1].explanation, 'L is 2 cm longer than M.');
});

test('a number missing from the piece stays missing', () => {
  const [{ label, file, measurements }, l] = outfit.shirt.sizes;
  const chart = garmentChart({ ...outfit.shirt, sizes: [{ label, file, measurements }, { ...l, measurements: { chest: 58 } }] }, 'shirt');
  assert.deepEqual(chart.rows[1].values, { M: 71, L: null });
  assert.equal(compareSizes({ chart, wearer }).areas[1].source[1].text, 'Not listed');
});

test('screen readers hear ranges and units in words', () => {
  const [chest] = compareSizes({ chart: body, wearer }).areas;
  assert.equal(
    spoken(chest),
    'Chest. Fits M and L. You: 99 centimeters. M: 93 to 99 centimeters, L: 99 to 105 centimeters. Your chest, 99 centimeters, is in the range for M (93 to 99 centimeters) and L (99 to 105 centimeters).',
  );
});
