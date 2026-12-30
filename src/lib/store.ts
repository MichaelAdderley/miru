/**
 * Everything the app keeps, in one SQLite file inside the app on this phone. There is no account, and nothing here uses
 * the network. Body data must never reach a log, so errors from this file are not reported with their values.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { Saved, Units } from './body.ts';
import type { Preference } from './fit/index.ts';

export type Db = Pick<SQLiteDatabase, 'execAsync' | 'runAsync' | 'getFirstAsync' | 'getAllAsync' | 'withTransactionAsync'>;

/** `sample` is the made-up person. `mine` is the person using the app. */
export type Profile = { kind: 'sample' } | { kind: 'mine'; units: Units; measurements: Saved[] };
/** `size` is null until one is chosen. A chosen size says something about a body, so it is deleted with it. */
export type Piece = { product: string; link: string | null; size: string | null };
export type Outfit = { shirt: Piece; pants: Piece; preference: Preference };
/** `profile` is null until the first choice is made. */
export type Everything = { profile: Profile | null; outfit: Outfit | null };

/** One entry per version of the file. Never change an entry once people have it: add another. */
const CHANGES = [
  `
  CREATE TABLE profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    kind TEXT NOT NULL CHECK (kind IN ('sample', 'mine')),
    units TEXT NOT NULL CHECK (units IN ('imperial', 'metric'))
  );
  CREATE TABLE measurement (
    area TEXT PRIMARY KEY CHECK (area IN ('height', 'weight', 'chest', 'waist', 'hips', 'inseam')),
    value REAL NOT NULL CHECK (value > 0),
    unit TEXT NOT NULL CHECK (unit IN ('cm', 'in', 'kg', 'lb')),
    obtained TEXT NOT NULL CHECK (obtained IN ('entered', 'estimated')),
    edited_at TEXT NOT NULL
  );
  CREATE TABLE outfit (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    shirt_product TEXT NOT NULL, shirt_size TEXT NOT NULL,
    pants_product TEXT NOT NULL, pants_size TEXT NOT NULL,
    preference TEXT CHECK (preference IN ('closer', 'roomier'))
  );
  `,
  // Keeps product links, and lets a product stay without a size.
  `
  CREATE TABLE outfit_new (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    shirt_product TEXT NOT NULL, shirt_link TEXT, shirt_size TEXT,
    pants_product TEXT NOT NULL, pants_link TEXT, pants_size TEXT,
    preference TEXT CHECK (preference IN ('closer', 'roomier'))
  );
  INSERT INTO outfit_new SELECT id, shirt_product, NULL, shirt_size, pants_product, NULL, pants_size, preference FROM outfit;
  DROP TABLE outfit;
  ALTER TABLE outfit_new RENAME TO outfit;
  `,
];

/** Prepares the file. Run once each time it is opened. */
export async function prepare(db: Db) {
  // Deleted body data is overwritten with zeros, not just forgotten.
  await db.execAsync('PRAGMA secure_delete = ON');
  const found = (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
  if (found > CHANGES.length) throw new Error('The saved data comes from a newer version of the app');
  if (found === CHANGES.length) return;
  await db.withTransactionAsync(async () => {
    for (const change of CHANGES.slice(found)) await db.execAsync(change);
    await db.execAsync(`PRAGMA user_version = ${CHANGES.length}`);
  });
}

export async function load(db: Db): Promise<Everything> {
  const profile = await db.getFirstAsync<{ kind: Profile['kind']; units: Units }>('SELECT kind, units FROM profile');
  const measurements = await db.getAllAsync<Saved>('SELECT area, value, unit, obtained, edited_at AS editedAt FROM measurement ORDER BY rowid');
  const outfit = await db.getFirstAsync<Record<'shirt_product' | 'pants_product', string> & Record<'shirt_link' | 'shirt_size' | 'pants_link' | 'pants_size', string | null> & { preference: Preference }>('SELECT * FROM outfit');
  return {
    profile: profile && (profile.kind === 'mine' ? { kind: 'mine', units: profile.units, measurements } : { kind: 'sample' }),
    outfit: outfit && {
      shirt: { product: outfit.shirt_product, link: outfit.shirt_link, size: outfit.shirt_size },
      pants: { product: outfit.pants_product, link: outfit.pants_link, size: outfit.pants_size },
      preference: outfit.preference,
    },
  };
}

/** Replaces the whole profile, or changes nothing if any part fails. The sample person never has saved measurements. */
export async function saveProfile(db: Db, profile: Profile) {
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR REPLACE INTO profile (id, kind, units) VALUES (1, ?, ?)', profile.kind, profile.kind === 'mine' ? profile.units : 'imperial');
    await db.runAsync('DELETE FROM measurement');
    if (profile.kind === 'sample') return;
    for (const { area, value, unit, obtained, editedAt } of profile.measurements)
      await db.runAsync('INSERT INTO measurement (area, value, unit, obtained, edited_at) VALUES (?, ?, ?, ?, ?)', area, value, unit, obtained, editedAt);
  });
}

export async function saveOutfit(db: Db, { shirt, pants, preference }: Outfit) {
  await db.runAsync('INSERT OR REPLACE INTO outfit (id, shirt_product, shirt_link, shirt_size, pants_product, pants_link, pants_size, preference) VALUES (1, ?, ?, ?, ?, ?, ?, ?)', shirt.product, shirt.link, shirt.size, pants.product, pants.link, pants.size, preference);
}

/**
 * Every folder that can hold a body: an avatar, or a photo it was made from. A new avatar or photo must be kept in `body`,
 * so that deleting always finds it. The others are where versions before 2026-12-30 kept downloaded bodies and photo copies.
 */
export const BODY_FOLDERS = [
  { place: 'document', name: 'body' },
  { place: 'cache', name: 'models' },
  { place: 'cache', name: 'ImagePicker' },
  { place: 'cache', name: 'ImageManipulator' },
] as const;
export type Folder = { exists: boolean; delete: () => void };

/** What is left of an outfit without the body: which products, and where they are sold. */
export const withoutBody = ({ shirt, pants }: Outfit): Outfit => ({ shirt: { ...shirt, size: null }, pants: { ...pants, size: null }, preference: null });

/**
 * Deletes the avatar and all body data from this phone, and keeps the saved products with their links.
 * Files go first: if anything fails, the profile is still there, so the person sees it and can try again.
 */
export async function deleteBody(db: Db, folders: Folder[]) {
  for (const folder of folders) if (folder.exists) folder.delete();
  if (folders.some(({ exists }) => exists)) throw new Error('A body folder could not be deleted');
  await db.withTransactionAsync(async () => {
    // Every table except the outfit, so a table added later, such as saved fit results, is emptied without being listed here.
    const tables = await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'outfit'");
    for (const { name } of tables) await db.runAsync(`DELETE FROM "${name}"`);
    await db.runAsync('UPDATE outfit SET shirt_size = NULL, pants_size = NULL, preference = NULL');
  });
}
