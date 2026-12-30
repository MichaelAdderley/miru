import type { Area, AreaResult, Chart, ChartRow, Measurement, Missing } from './types.ts';
import { amount, comparable, fromCm, interval, listed, SAME, toCm, usable } from './units.ts';

/** Words for a sentence: "M", "M and L" or "S, M and L". */
export const list = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** What the overall result needs besides the area itself. */
export type Judged = AreaResult & {
  around: boolean;
  /** In cm, by size. */
  ranges: Map<string, [number, number]>;
  /** Exactly halfway between two sizes, so neither is nearer. */
  halfway: boolean;
};

const NAMES: Record<Area, string> = { chest: 'chest', waist: 'waist', hips: 'hips', inseam: 'inseam', sleeve: 'sleeve', length: 'length' };
export const your = (area: Area) => `your ${NAMES[area]}`;
const Your = (area: Area) => `Your ${NAMES[area]}`;

/** The person's number for this row, or why there isn't one. */
function find(row: ChartRow, wearer: Measurement[]): Measurement | Extract<Missing, 'user' | 'unconfirmed' | 'landmark'> {
  const wanted = row.dimension === 'length' ? 'length' : 'circumference';
  const all = wearer.filter(({ area, dimension, value }) => area === row.area && dimension === wanted && Number.isFinite(value) && value > 0);
  if (!all.length) return 'user';
  const here = all.filter(({ landmark }) => row.landmark !== null && landmark === row.landmark);
  if (!here.length) return 'landmark';
  return here.find(({ confirmed }) => confirmed) ?? 'unconfirmed';
}

/** An estimate at the right place, to show with its label. It is never compared. */
const estimate = (row: ChartRow, wearer: Measurement[]) => wearer.find(({ area, landmark, confirmed }) => area === row.area && landmark === row.landmark && !confirmed);

const WHY: Record<Exclude<Missing, 'chart'>, (row: ChartRow) => string> = {
  user: ({ area }) => `Add ${your(area)} measurement to compare it.`,
  unconfirmed: ({ area }) => `${Your(area)} measurement is an estimate. Measure it yourself to compare it.`,
  landmark: ({ area, landmark }) => (landmark === null ? `The chart doesn’t say where it measures the ${NAMES[area]}, so it isn’t compared with yours.` : `The chart measures the ${NAMES[area]} at a different place than you did, so the two aren’t compared.`),
  'half-width': () => 'The chart gives a flat width, but doesn’t say it’s half of the way around, so it isn’t compared with your body.',
  unit: () => 'The chart doesn’t say whether this is inches or centimeters.',
  type: () => 'The chart doesn’t say whether this describes a body or the garment.',
};

export function judge(row: ChartRow, chart: Chart, wearer: Measurement[]): Judged {
  const { unit, type, sizes } = chart;
  const found = find(row, wearer);
  const me = typeof found === 'string' ? null : found;
  const base = {
    area: row.area,
    label: row.label,
    source: sizes.map((size) => ({ size, text: listed(row.values[size] ?? null, unit) })),
    user: found === 'unconfirmed' ? `${estimate(row, wearer)!.value} ${estimate(row, wearer)!.unit} (estimate)` : me && `${me.value} ${me.unit}${unit && unit !== me.unit ? ` (${fromCm(toCm(me.value, me.unit), unit)} ${unit})` : ''}`,
    sizes: [] as string[],
    room: null,
    around: row.dimension !== 'length',
    ranges: new Map<string, [number, number]>(),
    halfway: false,
  };
  const none = (missing: Missing, explanation: string): Judged => ({ ...base, result: 'not-listed', missing, explanation });

  if (!sizes.some((size) => usable(row.values[size]))) return none('chart', `${row.label}: not listed.`);
  if (type === null) return none('type', WHY.type(row));
  if (unit === null) return none('unit', WHY.unit(row));
  for (const size of sizes) {
    const range = interval(row, row.values[size], unit);
    if (range) base.ranges.set(size, range);
  }
  if (type === 'garment') return { ...base, ...garment(row, chart, me, typeof found === 'string' ? found : null, base.ranges) };
  if (!comparable(row)) return none('half-width', WHY['half-width'](row));
  if (!me) return none(found as Missing & keyof typeof WHY, WHY[found as keyof typeof WHY](row));

  const cm = toCm(me.value, me.unit);
  const named = (size: string) => `${size} (${listed(row.values[size], unit)})`;
  const start = `${Your(row.area)}, ${base.user},`;
  const inside = sizes.filter((size) => {
    const range = base.ranges.get(size);
    return range && cm >= range[0] - SAME && cm <= range[1] + SAME;
  });
  if (inside.length) return { ...base, result: 'fits', missing: null, sizes: inside, explanation: `${start} is in the range for ${list(inside.map(named))}.` };
  // It isn't in any listed size. If a size has no number, it could be in that one.
  const blank = sizes.filter((size) => !base.ranges.has(size));
  if (blank.length) return none('chart', `${row.label} isn’t listed for ${list(blank)}, and yours isn’t in the sizes that are listed.`);

  const smaller = sizes.filter((size) => base.ranges.get(size)![1] < cm);
  const larger = sizes.filter((size) => base.ranges.get(size)![0] > cm);
  const top = Math.max(...smaller.map((size) => base.ranges.get(size)![1]));
  const bottom = Math.min(...larger.map((size) => base.ranges.get(size)![0]));
  const below = smaller.filter((size) => top - base.ranges.get(size)![1] < SAME);
  const above = larger.filter((size) => base.ranges.get(size)![0] - bottom < SAME);
  if (!below.length) return { ...base, result: 'outside', missing: null, explanation: `${start} is below the smallest listed, ${list(above.map(named))}.` };
  if (!above.length) return { ...base, result: 'outside', missing: null, explanation: `${start} is above the largest listed, ${list(below.map(named))}.` };
  return {
    ...base,
    result: 'between',
    missing: null,
    sizes: [...below, ...above],
    halfway: Math.abs(cm - top - (bottom - cm)) < SAME,
    explanation: `${start} falls between ${list(below.map(named))} and ${list(above.map(named))}.`,
  };
}

/** Garment measurements only ever show room or length. They don't say whether a size fits. */
function garment(row: ChartRow, chart: Chart, me: Measurement | null, missing: Missing | null, ranges: Map<string, [number, number]>) {
  const unit = chart.unit!;
  const sizes = chart.sizes.filter((size) => usable(row.values[size]));
  const absent = chart.sizes.filter((size) => !sizes.includes(size)).map((size) => ` ${size}: not listed.`).join('');
  // Between the sizes themselves, any number can be compared, because they are all measured the same way.
  const point = (size: string) => row.values[size] as number;
  const exact = sizes.every((size) => typeof row.values[size] === 'number');
  const [first, last] = [sizes[0], sizes[sizes.length - 1]];
  const gap = exact && sizes.length > 1 ? fromCm(toCm(point(last) - point(first), unit), unit) : null;
  const more = row.dimension === 'length' ? ['longer', 'shorter'] : ['wider', 'narrower'];
  const step = gap === null ? '' : gap === 0 ? `${first} and ${last} are the same.` : `${last} is ${amount(Math.abs(gap), unit)} ${gap > 0 ? more[0] : more[1]} than ${first}.`;

  if (me && comparable(row) && exact) {
    const room = sizes.map((size) => {
      const value = fromCm(ranges.get(size)![0] - toCm(me.value, me.unit), me.unit);
      const length = row.dimension === 'length';
      const words = length ? ['longer than', 'shorter than'] : ['larger around than', 'smaller around than'];
      const text = value === 0 ? `the same ${length ? 'length' : 'size around'} as` : `${amount(Math.abs(value), me.unit)} ${words[value > 0 ? 0 : 1]}`;
      return { size, value, text };
    });
    const said = room.map(({ size, text }) => `${size} is ${text} ${your(row.area)}`);
    const halved = row.dimension === 'flat-width' ? ' The chart’s flat width is half of the way around, so it was doubled.' : '';
    return { result: 'room' as const, missing: null, room, explanation: `${said.join('. ')}.${absent}${halved}` };
  }
  const reason = !comparable(row) ? 'half-width' : missing;
  // A shirt's length has no body measurement to go with it, so there is nothing to ask for.
  const why = !reason || reason === 'chart' || row.area === 'length' ? '' : ` ${WHY[reason](row)}`;
  return { result: 'room' as const, missing: reason, room: null, explanation: `${step}${absent}${why}`.trim() };
}
