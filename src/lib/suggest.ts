import { toHeightWeight, type Entry, type Units } from './units.ts';

export type Average = 'men' | 'women';
export type Tape = 'chest' | 'waist' | 'hips';
export const TAPES: Tape[] = ['chest', 'waist', 'hips'];

// Size in cm = a × (height / 170)^b × (weight / 70)^c.
// Fitted to 6,068 people in the US Army's public ANSUR II survey, and checked on 507 other adults (Heinz 2003).
// That survey measured the waist at the navel, so the waist is scaled to the narrowest part, which is what we ask for.
// Half of people are within about 3 cm of these, and nine in ten within about 8 cm.
const FORMULAS: Record<Average, Record<Tape, [number, number, number]>> = {
  men: { chest: [97.47, -0.492, 0.508], waist: [80.67, -0.823, 0.728], hips: [94.18, -0.248, 0.452] },
  women: { chest: [94.22, -0.57, 0.523], waist: [75.38, -0.897, 0.719], hips: [102.67, -0.296, 0.462] },
};

/** Typical sizes for a height and weight, ready for the form. Null until both are filled in, or if too few people that size were measured. */
export function suggest(entry: Entry, units: Units, average: Average): Record<Tape, string> | null {
  const person = toHeightWeight(entry, units);
  if (typeof person === 'string') return null;
  const { height_cm, weight_kg } = person;
  const build = weight_kg / (height_cm / 100) ** 2;
  if (build < 17.5 || build > 40) return null;
  const size = (tape: Tape) => {
    const [a, b, c] = FORMULAS[average][tape];
    const cm = a * (height_cm / 170) ** b * (weight_kg / 70) ** c;
    // Whole centimetres or half inches: finer would look more exact than it is.
    return String(units === 'metric' ? Math.round(cm) : Math.round((cm / 2.54) * 2) / 2);
  };
  return { chest: size('chest'), waist: size('waist'), hips: size('hips') };
}

/** Puts suggestions into the given fields only, so sizes the person typed are never replaced. */
export function fill(entry: Entry, units: Units, average: Average, fields: Tape[]): Entry {
  const sizes = suggest(entry, units, average);
  return { ...entry, ...Object.fromEntries(fields.map((field) => [field, sizes?.[field] ?? ''])) };
}
