export type Unit = 'cm' | 'in';
export type Area = 'chest' | 'waist' | 'hips' | 'inseam' | 'sleeve' | 'length';

/** One number about the person, as they gave it. */
export type Measurement = {
  area: Area;
  /** The exact place on the body, such as "natural waist". Only the same place is ever compared. */
  landmark: string;
  dimension: 'circumference' | 'length';
  value: number;
  unit: Unit;
  /** False for an estimate the person hasn't checked. Those are never used for sizing. */
  confirmed: boolean;
};

/** A number, a range from low to high, or null when the source doesn't say. */
export type ChartValue = number | [low: number, high: number] | null;

type RowBase = {
  area: Area;
  /** The source's own name for it. */
  label: string;
  /** Where it applies on the body. Null when the source doesn't say. */
  landmark: string | null;
  /** How the source says it is measured. */
  how?: string;
  /** One value per size, exactly as listed and in the chart's unit. */
  values: Record<string, ChartValue>;
};

export type ChartRow = RowBase &
  (
    | { dimension: 'circumference' | 'length' }
    /** Set `halfOfCircumference` only when the source says so. Without it, a flat width is never compared with a body. */
    | { dimension: 'flat-width'; halfOfCircumference: boolean }
  );

export type Chart = {
  /** Whether the numbers describe the body a size is meant for, or the finished garment. Null when the source doesn't say. */
  type: 'body' | 'garment' | null;
  unit: Unit | null;
  garment: 'shirt' | 'pants';
  source: { kind: 'retailer' | 'measured' | 'made-up'; url: string | null; checkedOn: string };
  /** The exact product and market it belongs to. */
  scope: { product: string; market: string; colorways?: string[] };
  /** Labels as sold, smallest first. */
  sizes: string[];
  rows: ChartRow[];
};

/** Only ever breaks a tie. */
export type Preference = 'closer' | 'roomier' | null;

/**
 * - `fits`: a body chart lists this measurement for one or more sizes.
 * - `between`: it falls between two listed sizes.
 * - `outside`: it is below the smallest or above the largest listed size.
 * - `room`: garment measurements. They show differences, and never say that a size fits.
 * - `not-listed`: there is nothing to compare. `missing` says why.
 */
export type AreaOutcome = 'fits' | 'between' | 'outside' | 'room' | 'not-listed';
export type Missing = 'chart' | 'user' | 'unconfirmed' | 'landmark' | 'half-width' | 'unit' | 'type';

export type AreaResult = {
  area: Area;
  label: string;
  /** What the source lists for each size, unchanged. */
  source: { size: string; text: string }[];
  /** The person's number as they gave it, with the chart's unit beside it if that is different. An estimate says so. */
  user: string | null;
  result: AreaOutcome;
  missing: Missing | null;
  /** The sizes this area points to. */
  sizes: string[];
  /** Garment charts only: how much larger the garment is than the body, in the person's unit. */
  room: { size: string; value: number; text: string }[] | null;
  explanation: string;
};

export type Comparison = {
  /** Changes when the rules do, so a saved result can be recognised as old. */
  rules: number;
  overall: 'suggested' | 'between' | 'insufficient';
  headline: 'Suggested size' | 'Between sizes' | 'Insufficient data';
  /** The suggested size, or the sizes it is between. */
  sizes: string[];
  why: string;
  /** What the result rests on. */
  basis: string;
  areas: AreaResult[];
  preference: { asked: Preference; used: boolean; why: string | null };
};
