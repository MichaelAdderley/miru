export type Units = 'imperial' | 'metric';
export type Body = { height_cm: number; weight_kg: number; chest_cm: number; waist_cm: number; hips_cm: number };
export type Entry = { feet: string; height: string; weight: string; chest: string; waist: string; hips: string };

export const EMPTY: Entry = { feet: '', height: '', weight: '', chest: '', waist: '', hips: '' };

const INCH = 2.54;
const POUND = 0.45359237;
const round = (value: number) => Math.round(value * 10) / 10;
// Accepts a comma as the decimal point.
const number = (text: string) => (/^\d+([.,]\d*)?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : NaN);

// The same limits as the database.
const LIMITS: [keyof Body, keyof Entry, string, number, number][] = [
  ['height_cm', 'height', 'height', 135, 215],
  ['weight_kg', 'weight', 'weight', 35, 200],
  ['chest_cm', 'chest', 'chest', 65, 170],
  ['waist_cm', 'waist', 'waist', 50, 170],
  ['hips_cm', 'hips', 'hips', 65, 170],
];

/** Typed text to centimetres and kilograms, or a message about the first thing to fix. */
export const toBody = (entry: Entry, units: Units) => read(entry, units, LIMITS) as Body | string;
export const toHeightWeight = (entry: Entry, units: Units) => read(entry, units, LIMITS.slice(0, 2)) as Pick<Body, 'height_cm' | 'weight_kg'> | string;

function read(entry: Entry, units: Units, limits: typeof LIMITS) {
  const imperial = units === 'imperial';
  const body = {} as Body;
  for (const [key, field, name, low, high] of limits) {
    let value = number(entry[field]);
    if (key === 'height_cm' && imperial) {
      // Inches may be left empty: 6 feet is 6 feet 0.
      const inches = entry.height.trim() ? number(entry.height) : 0;
      if (inches >= 12) return 'Inches should be less than 12.';
      value = number(entry.feet) * 12 + inches;
    }
    if (Number.isNaN(value)) return `Enter your ${name}.`;
    const factor = !imperial ? 1 : key === 'weight_kg' ? POUND : INCH;
    const metric = round(value * factor);
    if (metric < low || metric > high) {
      const unit = key === 'weight_kg' ? (imperial ? 'lb' : 'kg') : imperial ? 'in' : 'cm';
      return `Check your ${name}. It should be between ${Math.ceil(low / factor)} and ${Math.floor(high / factor)} ${unit}.`;
    }
    body[key] = metric;
  }
  return body;
}

/** Changes the units of what's typed so far. Sizes that aren't all filled in yet are cleared. */
export function convert(entry: Entry, from: Units, to: Units): Entry {
  const body = toBody(entry, from);
  if (typeof body !== 'string') return toEntry(body, to);
  const person = toHeightWeight(entry, from);
  if (typeof person === 'string') return EMPTY;
  return { ...toEntry({ ...person, chest_cm: 0, waist_cm: 0, hips_cm: 0 }, to), chest: '', waist: '', hips: '' };
}

/** Saved measurements back to text, for editing. */
export function toEntry(body: Body, units: Units): Entry {
  const show = (value: number, factor: number) => String(units === 'metric' ? round(value) : round(value / factor));
  const inches = round(body.height_cm / INCH);
  return {
    feet: units === 'metric' ? '' : String(Math.floor(inches / 12)),
    height: units === 'metric' ? String(round(body.height_cm)) : String(round(inches % 12)),
    // Stored to 0.1 kg, which is coarser than 0.1 lb, so pounds come back to the nearest half.
    weight: units === 'metric' ? String(round(body.weight_kg)) : String(Math.round((body.weight_kg / POUND) * 2) / 2),
    chest: show(body.chest_cm, INCH),
    waist: show(body.waist_cm, INCH),
    hips: show(body.hips_cm, INCH),
  };
}
