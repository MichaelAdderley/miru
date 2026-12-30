import type { Area, AreaResult, Chart, ChartRow } from './fit/index.ts';

/** How one number is measured on the piece. `halfOfCircumference` only goes on a flat width the source calls half. */
type Point = { label: string; how: string; landmark: string | null } & ({ dimension: 'circumference' | 'length' } | { dimension: 'flat-width'; halfOfCircumference: boolean });

/** One piece as its shop describes it. `assets/fixtures/outfit.json` holds two of these. */
export type Item = {
  id: string;
  name: string;
  colorway: string;
  /** The product's page, once it's a real product. */
  link: string | null;
  market: string;
  source: { kind: 'made-up' | 'retailer' | 'measured'; name: string; checkedOn: string };
  /** `verified` was checked against the real piece, `approximate` is a stand-in shape, and `photo` has no 3D shape at all. */
  model: 'verified' | 'approximate' | 'photo';
  /** `approximate` when the back was filled in without a source that shows it. It stays labeled however good the front is. */
  back: 'verified' | 'approximate';
  /** The numbers below describe the garment. A chart for bodies is a separate record. */
  describes: 'garment';
  unit: 'cm' | 'in';
  points: Partial<Record<Area, Point>>;
  sizes: { label: string; file: string; measurements: Partial<Record<Area, number>> }[];
};

const FIDELITY: Record<Item['model'], string> = { verified: 'Garment model', approximate: 'Approximate garment', photo: 'Photo reference only' };

/** How far the picture can be trusted. This is about the 3D shape only, never about the size. One label per line. */
export const fidelity = ({ model, back }: Pick<Item, 'model' | 'back'>) => [FIDELITY[model], ...(back === 'approximate' && model !== 'photo' ? ['Approximate back'] : [])];

/** Stays on the 3D view, so turning the model never shows a guessed back without saying so. */
export function backNote(items: Pick<Item, 'model' | 'back' | 'name'>[]): string | null {
  const shown = items.filter(({ model }) => model !== 'photo');
  const guessed = shown.filter(({ back }) => back === 'approximate');
  if (!guessed.length) return null;
  return guessed.length === shown.length ? 'Backs are approximate' : `Approximate back: ${guessed.map(({ name }) => name).join(', ')}`;
}

/** The saved size if this exact product still has it, or its first size. */
export const savedSize = (item: Item, saved: { product: string; size: string | null } | undefined): string =>
  (saved?.product === item.id && item.sizes.find(({ label }) => label === saved.size)?.label) || item.sizes[0].label;

/** The piece's own measurements as a chart. The same numbers shape the 3D files, so they are written down only once. */
export function garmentChart(item: Item, garment: Chart['garment']): Chart {
  return {
    type: item.describes,
    unit: item.unit,
    garment,
    source: { kind: item.source.kind, url: item.link, checkedOn: item.source.checkedOn },
    scope: { product: item.id, market: item.market, colorways: [item.colorway] },
    sizes: item.sizes.map(({ label }) => label),
    rows: Object.entries(item.points).map(([area, point]): ChartRow => ({
      ...point,
      area: area as Area,
      values: Object.fromEntries(item.sizes.map(({ label, measurements }) => [label, measurements[area as Area] ?? null])),
    })),
  };
}

const and = (sizes: string[]) => sizes.join(' and ');

/** The result in a few words. Garment measurements have none, because they don't say that a size fits. */
export function outcome({ result, sizes, missing }: AreaResult): string | null {
  if (result === 'fits') return `Fits ${and(sizes)}`;
  if (result === 'between') return `Between ${and(sizes)}`;
  if (result === 'outside') return 'Outside the chart';
  if (result === 'room') return null;
  // The chart does list it, but there is nothing to compare it with, such as an estimate.
  return missing === 'chart' ? 'Not listed' : 'Not compared';
}

/** "cm" and "93–99" in words a screen reader says clearly. */
const aloud = (text: string) => text.replace(/(\d)–(?=\d)/g, '$1 to ').replace(/\bcm\b/g, 'centimeters').replace(/(\d) in\b(?! the)/g, '$1 inches');

/** One area in the order it is shown. */
export function spoken(area: AreaResult) {
  const values = area.source.map(({ size, text }) => `${size}: ${text}`).join(', ');
  return aloud([area.label, outcome(area), area.user && `You: ${area.user}`, values, area.explanation].filter(Boolean).map((part) => part!.replace(/\.$/, '')).join('. ') + '.');
}
