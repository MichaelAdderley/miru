/**
 * FR-04: compares sizes with fixed rules, on the phone. The same input always gives the same answer, and nothing here
 * knows about the 3D view. It reports what the source supports, and says so when that isn't enough.
 */
import { judge, list, your, type Judged } from './areas.ts';
import type { Area, AreaResult, Chart, Comparison, Measurement, Preference } from './types.ts';
import { SAME } from './units.ts';

export type { Area, AreaOutcome, AreaResult, Chart, ChartRow, ChartValue, Comparison, Measurement, Preference, Unit } from './types.ts';

/** Raise this when a rule changes. */
export const RULES = 1;
export const STYLE_ONLY = 'Style preview only · Not enough data to compare sizes.';

/** Without this area, nothing can be suggested. */
const KEY: Record<Chart['garment'], Area> = { shirt: 'chest', pants: 'waist' };
const HEADLINES = { suggested: 'Suggested size', between: 'Between sizes', insufficient: 'Insufficient data' } as const;
const SOURCES: Record<Chart['source']['kind'], string> = { retailer: 'retailer', measured: 'hand-measured', 'made-up': 'made-up' };

/** The chart for exactly this product, market and color. Another market's or product's chart is never used instead. */
export function findChart(charts: Chart[], type: Chart['type'], wanted: { product: string; market: string; colorway: string }): Chart | null {
  return (
    charts.find(({ type: kind, scope }) => kind === type && scope.product === wanted.product && scope.market === wanted.market && (!scope.colorways || scope.colorways.includes(wanted.colorway))) ?? null
  );
}

/** "32 × 30" or "W32 L30" is two labels, waist and inseam. They are names to show, never measurements to compare. */
export function waistByInseam(label: string): { waist: string; inseam: string } | null {
  const match = /^\s*W?\s*(\d+(?:\.\d+)?)\s*(?:[x×/]\s*L?|L)\s*(\d+(?:\.\d+)?)\s*$/i.exec(label);
  return match && { waist: match[1], inseam: match[2] };
}

type Verdict = Pick<Comparison, 'overall' | 'sizes' | 'why'> & { used?: boolean; note?: string };

export function compareSizes({ chart, wearer, preference = null }: { chart: Chart | null; wearer: Measurement[]; preference?: Preference }): Comparison {
  const judged = chart ? chart.rows.map((row) => judge(row, chart, wearer)) : [];
  const { used = false, note, ...verdict } = decide(chart, judged, preference);
  return {
    rules: RULES,
    headline: HEADLINES[verdict.overall],
    ...verdict,
    basis: basis(chart, judged),
    areas: judged.map(plain),
    preference: { asked: preference, used, why: preference ? (note ?? 'Your fit preference didn’t change this. It only decides between sizes that match equally.') : null },
  };
}

function plain(judged: Judged): AreaResult {
  const { around: _around, ranges: _ranges, halfway: _halfway, ...area } = judged;
  return area;
}

function basis(chart: Chart | null, areas: Judged[]) {
  if (!chart || areas.every(({ result }) => result === 'not-listed')) return STYLE_ONLY;
  const kind = SOURCES[chart.source.kind];
  if (chart.type === 'garment') return `Based on ${kind} garment measurements.`;
  return kind === 'retailer' ? 'Based on retailer size chart.' : `Based on a ${kind} size chart.`;
}

function decide(chart: Chart | null, areas: Judged[], preference: Preference): Verdict {
  const insufficient = (why: string): Verdict => ({ overall: 'insufficient', sizes: [], why });
  if (!chart) return insufficient('There is no size chart for this exact item.');
  if (chart.type === null) return insufficient('The chart doesn’t say whether it describes a body or the garment.');
  if (chart.unit === null) return insufficient('The chart doesn’t say whether it uses inches or centimeters.');
  if (chart.type === 'garment')
    return areas.some(({ result }) => result === 'room')
      ? insufficient('These are measurements of the garment. They show how the sizes differ, not which one to choose.')
      : insufficient('The chart lists no measurements for this item.');

  const key = KEY[chart.garment];
  const main = areas.filter(({ area }) => area === key);
  if (!main.some(({ result }) => result !== 'not-listed')) return insufficient(`A size needs ${your(key)}. ${main[0]?.explanation ?? 'The chart doesn’t list it.'}`);
  const compared = areas.filter(({ result }) => result !== 'not-listed');
  const skipped = areas.filter(({ result }) => result === 'not-listed').map(({ explanation }) => ` ${explanation}`).join('');
  const outside = compared.filter(({ result }) => result === 'outside');
  if (outside.length) return insufficient(`${[...matches(compared), ...outside.map(({ explanation }) => explanation.replace(/\.$/, ''))].map((part, i) => (i ? part.replace(/^Your/, 'your') : part)).join('; ')}.${skipped}`);

  const shared = chart.sizes.filter((size) => compared.every(({ sizes }) => sizes.includes(size)));
  const allFit = compared.every(({ result }) => result === 'fits');
  if (allFit && shared.length === 1) return { overall: 'suggested', sizes: shared, why: `${matches(compared).join('; ')}.${skipped}` };

  // A tie: every area allows the same sizes equally. A gap only counts if it's exactly halfway, so neither size is nearer.
  const tie = shared.length > 1 && compared.every(({ result, halfway }) => result === 'fits' || halfway);
  if (!tie) {
    const sizes = chart.sizes.filter((size) => compared.some((area) => area.sizes.includes(size)));
    return { overall: 'between', sizes, why: `${matches(compared).join('; ')}.${skipped}` };
  }
  const areasSaid = list(compared.map(({ area }) => your(area)));
  const equal = `${list(shared)} match ${areasSaid} equally.${skipped}`;
  if (!preference) return { overall: 'between', sizes: shared, why: equal };

  // Closer or roomier is about room around the body, so length can't decide it.
  const size = (label: string) => compared.filter(({ around }) => around).reduce((sum, { ranges }) => sum + ranges.get(label)![0] + ranges.get(label)![1], 0);
  const by = shared.map(size);
  const target = preference === 'closer' ? Math.min(...by) : Math.max(...by);
  if (Math.max(...by) - Math.min(...by) < SAME)
    return { overall: 'between', sizes: shared, why: equal, note: 'Your fit preference can’t decide this, because these sizes differ in length, not in room.' };
  const left = shared.filter((_, i) => Math.abs(by[i] - target) < SAME);
  const note = `You prefer a ${preference} fit, which points to ${list(left)}.`;
  return { overall: left.length === 1 ? 'suggested' : 'between', sizes: left, why: `${equal} ${note}`, used: true, note };
}

/** "M matches your chest", "your waist falls in L" or "your hips fall between M and L", with equal areas together. */
function matches(areas: Judged[]) {
  const groups = new Map<string, Judged[]>();
  for (const area of areas) {
    if (area.result === 'outside') continue;
    const id = `${area.result}:${area.sizes.join()}`;
    groups.set(id, [...(groups.get(id) ?? []), area]);
  }
  const said = [...groups.values()].map((group, i) => {
    const mine = list(group.map(({ area }) => your(area)));
    const many = group.length > 1 || group[0].area === 'hips';
    const sizes = group[0].sizes;
    if (group[0].result === 'between') return `${mine} ${many ? 'fall' : 'falls'} between ${list(sizes)}`;
    return i === 0 ? `${list(sizes)} ${sizes.length > 1 ? 'match' : 'matches'} ${mine}` : `${mine} ${many ? 'fall' : 'falls'} in ${sizes.length > 1 ? 'both ' : ''}${list(sizes)}`;
  });
  if (said.length) said[0] = said[0][0].toUpperCase() + said[0].slice(1);
  return said;
}
