import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { compareSizes, findChart, STYLE_ONLY, waistByInseam, type Area, type Chart, type ChartRow, type ChartValue, type Measurement, type Preference } from './index.ts';

// Every chart and person here is made up, and every answer was worked out by hand.
const me = (area: Area, value: number, unit: 'cm' | 'in' = 'cm', more: Partial<Measurement> = {}): Measurement => ({ area, landmark: area, dimension: area === 'inseam' ? 'length' : 'circumference', value, unit, confirmed: true, ...more });
const row = (area: Area, values: ChartRow['values'], more: object = {}): ChartRow => ({ area, label: area[0].toUpperCase() + area.slice(1), landmark: area, dimension: area === 'inseam' || area === 'length' ? 'length' : 'circumference', values, ...more }) as ChartRow;
const chart = (rows: ChartRow[], more: Partial<Chart> = {}): Chart => ({
  type: 'body',
  unit: 'cm',
  garment: rows.some(({ area }) => area === 'chest') ? 'shirt' : 'pants',
  source: { kind: 'retailer', url: null, checkedOn: '2026-12-30' },
  scope: { product: 'tee', market: 'US' },
  sizes: Object.keys(rows[0].values),
  rows,
  ...more,
});
const garment = (rows: ChartRow[], more: Partial<Chart> = {}) => chart(rows, { type: 'garment', ...more });
const compare = (c: Chart | null, wearer: Measurement[], preference: Preference = null) => compareSizes({ chart: c, wearer, preference });
const short = ({ overall, sizes }: ReturnType<typeof compare>) => [overall, ...sizes];

const CHEST = { S: [86, 92], M: [94, 100], L: [102, 108] } satisfies ChartRow['values'];
const WAIST = { S: [70, 76], M: [78, 84], L: [86, 92] } satisfies ChartRow['values'];
const SHIRT = chart([row('chest', CHEST), row('waist', WAIST)]);

// --- Inches and centimeters ---

test('inches and centimeters give the same answer, whichever side uses them', () => {
  const inches = chart([row('chest', { M: [38, 40], L: [41, 43] })], { unit: 'in' });
  assert.deepEqual(short(compare(inches, [me('chest', 39, 'in')])), ['suggested', 'M']);
  assert.deepEqual(short(compare(inches, [me('chest', 99.1)])), ['suggested', 'M']);
  assert.deepEqual(short(compare(SHIRT, [me('chest', 38, 'in')])), ['suggested', 'M']); // 96.5 cm
});

test('a value exactly on the edge of a range counts, also after converting', () => {
  const inches = chart([row('chest', { M: [38, 40], L: [41, 43] })], { unit: 'in' });
  for (const chest of [me('chest', 40, 'in'), me('chest', 101.6), me('chest', 38, 'in'), me('chest', 96.52)]) assert.deepEqual(short(compare(inches, [chest])), ['suggested', 'M']);
  assert.equal(compare(inches, [me('chest', 101.7)]).areas[0].result, 'between');
});

test('the source is shown as listed, and the person’s number as they gave it', () => {
  const [area] = compare(chart([row('chest', { M: [38, 40.5], L: 42 })], { unit: 'in' }), [me('chest', 99)]).areas;
  assert.deepEqual(area.source, [{ size: 'M', text: '38–40.5 in' }, { size: 'L', text: '42 in' }]);
  assert.equal(area.user, '99 cm (39 in)');
  assert.equal(area.explanation, 'Your chest, 99 cm (39 in), is in the range for M (38–40.5 in).');
});

test('a chart that doesn’t name its unit gives no size', () => {
  const result = compare({ ...SHIRT, unit: null }, [me('chest', 97)]);
  assert.deepEqual(short(result), ['insufficient']);
  assert.deepEqual([result.areas[0].result, result.areas[0].missing, result.basis], ['not-listed', 'unit', STYLE_ONLY]);
});

// --- Halves and ranges ---

test('one matching size is suggested, with the reason', () => {
  const result = compare(SHIRT, [me('chest', 97), me('waist', 80)]);
  assert.deepEqual([result.headline, result.sizes, result.why, result.basis], ['Suggested size', ['M'], 'M matches your chest and your waist.', 'Based on retailer size chart.']);
});

test('measurements in different sizes are between sizes, never a forced winner', () => {
  const result = compare(SHIRT, [me('chest', 97), me('waist', 88)]);
  assert.deepEqual([result.headline, result.sizes, result.why], ['Between sizes', ['M', 'L'], 'M matches your chest; your waist falls in L.']);
});

test('a value in the gap between two ranges is between sizes', () => {
  const result = compare(SHIRT, [me('chest', 100.5), me('waist', 80)]);
  assert.deepEqual([result.areas[0].result, result.areas[0].sizes], ['between', ['M', 'L']]);
  assert.equal(result.areas[0].explanation, 'Your chest, 100.5 cm, falls between M (94–100 cm) and L (102–108 cm).');
  assert.deepEqual([short(result), result.why], [['between', 'M', 'L'], 'Your chest falls between M and L; your waist falls in M.']);
});

test('single numbers on a body chart are matched exactly, and never turned into ranges', () => {
  const points = chart([row('chest', { M: 96, L: 104 })]);
  assert.deepEqual(short(compare(points, [me('chest', 96)])), ['suggested', 'M']);
  assert.deepEqual(short(compare(points, [me('chest', 97)])), ['between', 'M', 'L']);
});

test('smaller or larger than the whole chart gives no size', () => {
  const large = compare(SHIRT, [me('chest', 120), me('waist', 88)]);
  assert.deepEqual([short(large), large.areas[0].result], [['insufficient'], 'outside']);
  assert.equal(large.why, 'L matches your waist; your chest, 120 cm, is above the largest listed, L (102–108 cm).');
  assert.equal(compare(SHIRT, [me('chest', 80)]).areas[0].explanation, 'Your chest, 80 cm, is below the smallest listed, S (86–92 cm).');
});

test('a flat width is doubled only when the chart says it is half of the way around', () => {
  const width = (halfOfCircumference: boolean) => garment([row('chest', { M: 54, L: 58 }, { dimension: 'flat-width', halfOfCircumference })]);
  const [half] = compare(width(true), [me('chest', 99)]).areas;
  assert.deepEqual(half.room?.map(({ size, value }) => [size, value]), [['M', 9], ['L', 17]]);
  assert.deepEqual(half.source.map(({ text }) => text), ['54 cm', '58 cm']); // shown as listed, not doubled
  const [unsaid] = compare(width(false), [me('chest', 99)]).areas;
  assert.deepEqual([unsaid.room, unsaid.missing], [null, 'half-width']);
  assert.match(unsaid.explanation, /^L is 4 cm wider than M\. The chart gives a flat width, but doesn’t say it’s half/);
  // The same on a body chart.
  const body = chart([row('chest', { M: [47, 50] }, { dimension: 'flat-width', halfOfCircumference: false })]);
  assert.deepEqual([short(compare(body, [me('chest', 97)])), compare(body, [me('chest', 97)]).areas[0].missing], [['insufficient'], 'half-width']);
});

test('a circumference or an inseam is never doubled, even if the chart is marked wrongly', () => {
  const wrong = { halfOfCircumference: true };
  const pants = garment([row('waist', { M: 86 }, wrong), row('inseam', { M: 76 }, wrong)]);
  assert.deepEqual(compare(pants, [me('waist', 84), me('inseam', 78)]).areas.map(({ room }) => room?.[0].value), [2, -2]);
});

// --- Waist × inseam ---

const JEANS = chart([row('waist', { '32 × 30': [31.5, 32.5], '32 × 32': [31.5, 32.5], '34 × 30': [33.5, 34.5], '34 × 32': [33.5, 34.5] }), row('inseam', { '32 × 30': 30, '32 × 32': 32, '34 × 30': 30, '34 × 32': 32 })], { unit: 'in' });

test('waist × inseam sizes are matched on both numbers', () => {
  assert.deepEqual(short(compare(JEANS, [me('waist', 32, 'in'), me('inseam', 32, 'in')])), ['suggested', '32 × 32']);
  assert.deepEqual(short(compare(JEANS, [me('waist', 34, 'in'), me('inseam', 30, 'in')])), ['suggested', '34 × 30']);
});

test('without an inseam, both lengths are still possible, and roomier can’t choose a length', () => {
  const result = compare(JEANS, [me('waist', 32, 'in')], 'roomier');
  assert.deepEqual([short(result), result.preference.used], [['between', '32 × 30', '32 × 32'], false]);
  assert.equal(result.why, '32 × 30 and 32 × 32 match your waist equally. Add your inseam measurement to compare it.');
  assert.match(result.preference.why!, /differ in length, not in room/);
});

test('halfway in both waist and inseam, roomier settles the waist and leaves the inseam open', () => {
  const both = [me('waist', 33, 'in'), me('inseam', 31, 'in')];
  assert.deepEqual(short(compare(JEANS, both)), ['between', '32 × 30', '32 × 32', '34 × 30', '34 × 32']);
  assert.deepEqual(short(compare(JEANS, both, 'roomier')), ['between', '34 × 30', '34 × 32']);
});

test('size labels are split for showing, and never used as measurements', () => {
  for (const label of ['32 × 30', '32x30', 'W32 L30', '32/30', 'w32 x l30']) assert.deepEqual(waistByInseam(label), { waist: '32', inseam: '30' }, label);
  for (const label of ['M', '32', 'XL', '6x']) assert.equal(waistByInseam(label), null);
  const empty = chart([row('waist', { '32 × 30': null, '34 × 30': null })], { unit: 'in' });
  assert.deepEqual(short(compare(empty, [me('waist', 32, 'in')])), ['insufficient']);
});

// --- Finished garment or body ---

test('the PRD’s example: a 33 in waist against finished waists of 34 and 36 in', () => {
  const pants = garment([row('waist', { 32: 34, 34: 36 }), row('hips', { 32: null, 34: null }, { label: 'Seat' })], { unit: 'in' });
  const result = compare(pants, [me('waist', 33, 'in'), me('hips', 40, 'in')]);
  assert.deepEqual(result.areas[0].room?.map(({ value }) => value), [1, 3]);
  assert.equal(result.areas[0].explanation, '32 is 1 inch larger around than your waist. 34 is 3 inches larger around than your waist.');
  assert.equal(result.areas[1].explanation, 'Seat: not listed.');
  assert.deepEqual(short(result), ['insufficient']);
});

test('the same numbers mean different things on a body chart and a garment chart', () => {
  const rows = [row('chest', { M: 100, L: 108 })];
  const [body, finished] = [chart(rows), garment(rows)].map((c) => compare(c, [me('chest', 100)]));
  assert.deepEqual([short(body), body.areas[0].result, body.basis], [['suggested', 'M'], 'fits', 'Based on retailer size chart.']);
  assert.deepEqual([short(finished), finished.areas[0].result, finished.basis], [['insufficient'], 'room', 'Based on retailer garment measurements.']);
  assert.equal(finished.areas[0].explanation, 'M is the same size around as your chest. L is 8 cm larger around than your chest.');
});

test('a garment smaller than the body is reported as a number, without saying it won’t fit', () => {
  const [area] = compare(garment([row('chest', { M: 96 })]), [me('chest', 99)]).areas;
  assert.deepEqual([area.room?.[0].value, area.explanation], [-3, 'M is 3 cm smaller around than your chest.']);
});

test('a chart that doesn’t say body or garment gives no size', () => {
  const result = compare({ ...SHIRT, type: null }, [me('chest', 97)]);
  assert.deepEqual([short(result), result.areas[0].missing, result.basis], [['insufficient'], 'type', STYLE_ONLY]);
});

test('garment lengths without a matching body measurement compare the sizes with each other', () => {
  const [, length] = compare(garment([row('chest', { M: 108, L: 116 }), row('length', { M: 71, L: 73 })]), [me('chest', 99)]).areas;
  assert.deepEqual([length.room, length.user, length.explanation], [null, null, 'L is 2 cm longer than M.']);
});

// --- Ties and preference ---

const SHARED = chart([row('chest', { M: [93, 99], L: [99, 105] }), row('waist', { M: [78, 84], L: [84, 90] })]);
const EDGE = [me('chest', 99), me('waist', 84)];

test('a tie is between sizes until a preference breaks it, and the reason says so', () => {
  assert.deepEqual([short(compare(SHARED, EDGE)), compare(SHARED, EDGE).why], [['between', 'M', 'L'], 'M and L match your chest and your waist equally.']);
  const closer = compare(SHARED, EDGE, 'closer');
  assert.deepEqual([short(closer), closer.preference.used, closer.why], [['suggested', 'M'], true, 'M and L match your chest and your waist equally. You prefer a closer fit, which points to M.']);
  assert.deepEqual(short(compare(SHARED, EDGE, 'roomier')), ['suggested', 'L']);
});

test('exactly halfway between two sizes is a tie, and anything nearer to one is not', () => {
  assert.deepEqual(short(compare(SHIRT, [me('chest', 101)], 'roomier')), ['suggested', 'L']);
  const nearer = compare(SHIRT, [me('chest', 100.5)], 'roomier');
  assert.deepEqual([short(nearer), nearer.preference.used], [['between', 'M', 'L'], false]);
});

test('a preference never overrules the chart', () => {
  const clear = compare(SHIRT, [me('chest', 97), me('waist', 80)], 'roomier');
  assert.deepEqual([short(clear), clear.preference.used], [['suggested', 'M'], false]);
  assert.match(clear.preference.why!, /didn’t change this/);
  assert.deepEqual(short(compare(SHIRT, [me('chest', 97), me('waist', 88)], 'roomier')), ['between', 'M', 'L']); // a conflict isn't a tie
  assert.deepEqual(short(compare(garment([row('chest', { M: 108, L: 116 })]), EDGE, 'closer')), ['insufficient']);
});

test('one area can settle what another leaves tied', () => {
  assert.deepEqual(short(compare(SHARED, [me('chest', 99), me('waist', 80)], 'roomier')), ['suggested', 'M']);
});

// --- Missing data ---

test('an area the chart leaves out is “not listed”, and the rest still counts', () => {
  const result = compare(chart([row('chest', CHEST), row('hips', { S: null, M: null, L: null })]), [me('chest', 97), me('hips', 98)]);
  assert.deepEqual([short(result), result.why], [['suggested', 'M'], 'M matches your chest. Hips: not listed.']);
  assert.equal(result.areas[1].result, 'not-listed');
});

test('the same area measured at another place is not compared', () => {
  const low = chart([row('waist', { 32: [80, 84], 34: [85, 89] }, { landmark: 'where the waistband sits' })]);
  const result = compare(low, [me('waist', 82)]);
  assert.deepEqual([short(result), result.areas[0].result, result.areas[0].missing], [['insufficient'], 'not-listed', 'landmark']);
  const silent = compare(chart([row('waist', { 32: [80, 84] }, { landmark: null })]), [me('waist', 82)]);
  assert.match(silent.areas[0].explanation, /doesn’t say where it measures the waist/);
  const [area] = compare(garment(low.rows.map((r) => ({ ...r, values: { 32: 84, 34: 89 } })), { sizes: ['32', '34'] }), [me('waist', 82)]).areas;
  assert.deepEqual([area.room, area.missing], [null, 'landmark']);
});

test('without the main measurement there is no size, however well the rest matches', () => {
  const result = compare(SHIRT, [me('waist', 80)]);
  assert.deepEqual([short(result), result.why], [['insufficient'], 'A size needs your chest. Add your chest measurement to compare it.']);
});

test('an estimate that isn’t confirmed is never used', () => {
  const result = compare(SHIRT, [me('chest', 97, 'cm', { confirmed: false })]);
  assert.deepEqual([short(result), result.areas[0].missing, result.areas[0].user], [['insufficient'], 'unconfirmed', '97 cm (estimate)']);
});

test('a size without a number is never ruled in or out by guessing', () => {
  const partial = chart([row('chest', { M: [94, 100], L: null })]);
  assert.deepEqual(short(compare(partial, [me('chest', 97)])), ['suggested', 'M']);
  const beyond = compare(partial, [me('chest', 104)]);
  assert.deepEqual([short(beyond), beyond.areas[0].result], [['insufficient'], 'not-listed']);
});

test('impossible numbers count as not listed', () => {
  for (const bad of [[100, 94], 0, -5, NaN] as ChartValue[]) assert.equal(compare(chart([row('chest', { M: bad })]), [me('chest', 97)]).areas[0].explanation, 'Chest: not listed.');
  assert.equal(compare(SHIRT, [me('chest', NaN)]).areas[0].missing, 'user');
});

test('no chart at all is a style preview only', () => {
  const result = compare(null, EDGE);
  assert.deepEqual([result.headline, result.basis, result.areas], ['Insufficient data', 'Style preview only · Not enough data to compare sizes.', []]);
});

// --- Variants and markets ---

test('only the chart for the exact product, market and color is used', () => {
  const us = SHIRT;
  const eu = chart([row('chest', { 48: [94, 98], 50: [98, 102] })], { scope: { product: 'tee', market: 'EU' } });
  const slim = chart([row('chest', { M: [90, 94] })], { scope: { product: 'tee', market: 'US', colorways: ['Washed black'] } });
  const pick = (market: string, colorway = 'Ivory', product = 'tee') => findChart([slim, us, eu], 'body', { product, market, colorway });
  assert.equal(pick('US'), us);
  assert.equal(pick('EU'), eu);
  assert.equal(pick('US', 'Washed black'), slim);
  assert.equal(pick('UK'), null);
  assert.equal(pick('US', 'Ivory', 'other tee'), null);
  assert.equal(findChart([us], 'garment', { product: 'tee', market: 'US', colorway: 'Ivory' }), null);
  assert.deepEqual([short(compare(pick('US'), [me('chest', 97)])), short(compare(pick('EU'), [me('chest', 97)]))], [['suggested', 'M'], ['suggested', '48']]);
});

// --- Promises ---

test('the same input always gives the same answer, and nothing is changed', () => {
  const before = JSON.stringify([SHARED, EDGE]);
  const answers = new Set(Array.from({ length: 20 }, () => JSON.stringify(compare(SHARED, EDGE, 'closer'))));
  assert.deepEqual([answers.size, JSON.stringify([SHARED, EDGE])], [1, before]);
});

test('no result ever contains a percentage, or a promise about comfort', () => {
  const charts = [SHIRT, SHARED, JEANS, garment([row('chest', { M: 96, L: 108 }), row('length', { M: 71, L: 73 })]), null, { ...SHIRT, unit: null }, { ...SHIRT, type: null }];
  for (const c of charts)
    for (const chest of [80, 97, 99, 100.5, 101, 120])
      for (const preference of [null, 'closer', 'roomier'] as Preference[]) assert.doesNotMatch(JSON.stringify(compare(c, [me('chest', chest), me('waist', 84)], preference)), /%|percent|confiden|comfort|stretch|perfect|undefined|NaN|Infinity/i);
});

test('the rules don’t depend on the screen or the 3D view', () => {
  for (const name of readdirSync(new URL('.', import.meta.url)).filter((file) => !file.includes('.test.')))
    for (const [, from] of readFileSync(new URL(name, import.meta.url), 'utf8').matchAll(/from '([^']+)'/g)) assert.match(from, /^\.\//, `${name} imports ${from}`);
});
