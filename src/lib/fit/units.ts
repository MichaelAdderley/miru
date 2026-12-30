import type { ChartRow, ChartValue, Unit } from './types.ts';

const CM: Record<Unit, number> = { cm: 1, in: 2.54 };
/** Smaller than any tape measure can show. Only absorbs the computer's own rounding. */
export const SAME = 1e-6;

export const toCm = (value: number, unit: Unit) => value * CM[unit];
export const fromCm = (cm: number, unit: Unit) => Math.round((cm / CM[unit]) * 10) / 10 + 0; // + 0 turns -0 into 0

/** A listed value exactly as the source gives it, such as "38–40 in". */
export function listed(value: ChartValue, unit: Unit | null) {
  if (!usable(value)) return 'Not listed';
  const text = typeof value === 'number' ? String(value) : value[0] === value[1] ? String(value[0]) : `${value[0]}–${value[1]}`;
  return unit ? `${text} ${unit}` : text;
}

/** An amount in a sentence, such as "1 inch" or "9 cm". */
export const amount = (value: number, unit: Unit) => (unit === 'cm' ? `${value} cm` : `${value} ${value === 1 ? 'inch' : 'inches'}`);

/** False for a missing, impossible or back-to-front value, which all count as not listed. */
export function usable(value: ChartValue | undefined): value is number | [number, number] {
  if (value === null || value === undefined) return false;
  const [low, high] = typeof value === 'number' ? [value, value] : value;
  return Number.isFinite(low) && Number.isFinite(high) && low > 0 && low <= high;
}

/** False when a flat width can't be turned into a circumference, because the source doesn't say it is half of one. */
export const comparable = (row: ChartRow) => row.dimension !== 'flat-width' || row.halfOfCircumference === true;

/**
 * The low and high of a value in cm, ready to compare with a body. This is the only place anything is doubled:
 * a flat width that the source calls half of a circumference. A circumference, inseam or other length never is.
 */
export function interval(row: ChartRow, value: ChartValue | undefined, unit: Unit): [number, number] | null {
  if (!usable(value) || !comparable(row)) return null;
  const times = row.dimension === 'flat-width' ? 2 : 1;
  const [low, high] = typeof value === 'number' ? [value, value] : value;
  return [toCm(low * times, unit), toCm(high * times, unit)];
}
