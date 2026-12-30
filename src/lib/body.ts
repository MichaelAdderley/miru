import type { Measurement } from './fit/index.ts';

export type Units = 'imperial' | 'metric';
export type BodyArea = 'height' | 'weight' | 'chest' | 'waist' | 'hips' | 'inseam';
export type BodyUnit = 'cm' | 'in' | 'kg' | 'lb';
/** `entered` was typed by the person. `estimated` was worked out from height and weight, and stays an estimate until they type their own. */
export type Obtained = 'entered' | 'estimated';
/** One measurement as it is kept on the phone: the number exactly as given, never converted. */
export type Saved = { area: BodyArea; value: number; unit: BodyUnit; obtained: Obtained; editedAt: string };

/** What's typed in the form. `feet` is only for a height in feet and inches. */
export type Form = Record<BodyArea | 'feet', string>;
export const EMPTY: Form = { feet: '', height: '', weight: '', chest: '', waist: '', hips: '', inseam: '' };
export const AREAS: BodyArea[] = ['height', 'weight', 'chest', 'waist', 'hips', 'inseam'];

/** Where each tape measurement goes. These are the same words a size chart has to use to be compared. */
const TAPE: Partial<Record<BodyArea, { landmark: string; dimension: Measurement['dimension'] }>> = {
  chest: { landmark: 'around the chest, under the arms', dimension: 'circumference' },
  waist: { landmark: 'natural waist', dimension: 'circumference' },
  hips: { landmark: 'fullest part of the hips', dimension: 'circumference' },
  inseam: { landmark: 'crotch to hem', dimension: 'length' },
};
/** In cm and kg. Only there to catch a slip, such as inches typed as centimeters. */
const LIMITS: Record<BodyArea, [low: number, high: number]> = { height: [135, 215], weight: [35, 200], chest: [65, 170], waist: [50, 170], hips: [65, 170], inseam: [50, 110] };
const METRIC: Record<BodyUnit, number> = { cm: 1, in: 2.54, kg: 1, lb: 0.45359237 };

const round = (value: number) => Math.round(value * 10) / 10;
export const unitFor = (area: BodyArea, units: Units): BodyUnit => (area === 'weight' ? (units === 'metric' ? 'kg' : 'lb') : units === 'metric' ? 'cm' : 'in');
const inUnit = (value: number, from: BodyUnit, to: BodyUnit) => (from === to ? value : round((value * METRIC[from]) / METRIC[to]));
/** Accepts a comma as the decimal point. */
const number = (text: string) => (/^\d+([.,]\d*)?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : NaN);

/** One field as a number, null when it's empty, or NaN when it isn't a number. */
function typed(form: Form, area: BodyArea, units: Units): number | null {
  if (area !== 'height' || units === 'metric') return form[area].trim() ? number(form[area]) : null;
  if (!form.feet.trim() && !form.height.trim()) return null;
  // Inches may be left empty: 6 feet is 6 feet 0.
  const inches = form.height.trim() ? number(form.height) : 0;
  return inches < 12 ? round(number(form.feet) * 12 + inches) : NaN;
}

/** Every filled-in field, or a message about the first one to fix. Nothing has to be filled in. */
export function read(form: Form, units: Units): Partial<Record<BodyArea, number>> | string {
  const values: Partial<Record<BodyArea, number>> = {};
  for (const area of AREAS) {
    const value = typed(form, area, units);
    if (value === null) continue;
    if (Number.isNaN(value)) return `Check your ${area}. ${area === 'height' && units === 'imperial' ? 'Use feet, and inches under 12.' : 'Use numbers only.'}`;
    const unit = unitFor(area, units);
    const [low, high] = LIMITS[area].map((limit) => limit / METRIC[unit]);
    if (value < low - 0.05 || value > high + 0.05) return `Check your ${area}. It should be between ${Math.ceil(low)} and ${Math.floor(high)} ${unit}.`;
    values[area] = value;
  }
  return values;
}

function text(area: BodyArea, value: number, units: Units): Partial<Form> {
  if (area !== 'height' || units === 'metric') return { [area]: String(value) };
  return { feet: String(Math.floor(value / 12)), height: String(round(value % 12)) };
}

/** Saved measurements as text, in the units being shown. */
export const toForm = (saved: Saved[], units: Units): Form =>
  saved.reduce((form, { area, value, unit }) => ({ ...form, ...text(area, inUnit(value, unit, unitFor(area, units)), units) }), EMPTY);

/** Shows what's typed in other units. Text that isn't a number stays, so it can be fixed. */
export function switchUnits(form: Form, from: Units, to: Units): Form {
  if (from === to) return form;
  let next = { ...form };
  for (const area of AREAS) {
    const value = typed(form, area, from);
    if (value === null || Number.isNaN(value)) continue;
    next = { ...next, ...(area === 'height' && { feet: '' }), ...text(area, inUnit(value, unitFor(area, from), unitFor(area, to)), to) };
  }
  return next;
}

/** What to keep after the form is saved. A measurement nobody changed keeps its number, its units and its date. */
export function update(before: Saved[], values: Partial<Record<BodyArea, number>>, units: Units, estimated: BodyArea[], now: string): Saved[] {
  return AREAS.flatMap((area) => {
    const value = values[area];
    if (value === undefined) return [];
    const unit = unitFor(area, units);
    const obtained: Obtained = estimated.includes(area) ? 'estimated' : 'entered';
    const old = before.find((saved) => saved.area === area);
    return [old && old.obtained === obtained && inUnit(old.value, old.unit, unit) === value ? old : { area, value, unit, obtained, editedAt: now }];
  });
}

/** For the size rules. An estimate goes in unconfirmed, so it can be shown but never decides a size. */
export const forSizing = (saved: Saved[]): Measurement[] =>
  saved.flatMap(({ area, value, unit, obtained }) => {
    const place = TAPE[area];
    return place ? [{ ...place, area: area as Measurement['area'], value, unit: unit as Measurement['unit'], confirmed: obtained === 'entered' }] : [];
  });
