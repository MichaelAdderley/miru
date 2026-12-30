import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { after, test } from 'node:test';

import { forSizing, type Saved } from './body.ts';
import { compareSizes, type Chart } from './fit/index.ts';
import { BODY_FOLDERS, deleteBody, load, prepare, saveOutfit, saveProfile, withoutBody, type Db, type Folder, type Outfit, type Profile } from './store.ts';

// The same SQL the phone runs, on real SQLite files. Made-up people only.
const folder = mkdtempSync(join(tmpdir(), 'miru-store-'));
after(() => rmSync(folder, { recursive: true }));

function open(name: string) {
  const file = join(folder, name);
  const raw = new DatabaseSync(file);
  const db = {
    execAsync: async (sql: string) => raw.exec(sql),
    runAsync: async (sql: string, ...values: SQLInputValue[]) => raw.prepare(sql).run(...values),
    getFirstAsync: async (sql: string) => raw.prepare(sql).get() ?? null,
    getAllAsync: async (sql: string) => raw.prepare(sql).all().map((row) => ({ ...row })),
    withTransactionAsync: async (work: () => Promise<void>) => {
      raw.exec('BEGIN');
      try {
        await work();
        raw.exec('COMMIT');
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
  } as unknown as Db;
  return { db, raw, file };
}
/** Closes the file and opens it again, as a relaunch does. */
async function relaunch({ raw, file }: ReturnType<typeof open>) {
  raw.close();
  const next = open(file.slice(folder.length + 1));
  await prepare(next.db);
  return next;
}

const chest: Saved = { area: 'chest', value: 38.75, unit: 'in', obtained: 'entered', editedAt: '2026-12-30T10:00:00.000Z' };
const waist: Saved = { area: 'waist', value: 81, unit: 'cm', obtained: 'estimated', editedAt: '2026-12-29T10:00:00.000Z' };
const MINE: Extract<Profile, { kind: 'mine' }> = { kind: 'mine', units: 'imperial', measurements: [chest, waist] };
const OUTFIT: Outfit = { shirt: { product: 'sample-shirt', link: 'https://shop.example/tee?color=ivory', size: 'L' }, pants: { product: 'sample-pants', link: 'https://shop.example/pants', size: 'M' }, preference: 'roomier' };

test('a first launch has nothing saved', async () => {
  const phone = open('first.db');
  await prepare(phone.db);
  assert.deepEqual(await load(phone.db), { profile: null, outfit: null });
});

test('the profile and outfit come back after a relaunch, exactly as saved', async () => {
  const phone = open('relaunch.db');
  await prepare(phone.db);
  await saveProfile(phone.db, MINE);
  await saveOutfit(phone.db, OUTFIT);
  assert.deepEqual(await load((await relaunch(phone)).db), { profile: MINE, outfit: OUTFIT });
});

test('a correction replaces the old number, and a cleared one is gone', async () => {
  const phone = open('correct.db');
  await prepare(phone.db);
  await saveProfile(phone.db, MINE);
  const corrected = { ...chest, value: 40, editedAt: '2026-12-31T10:00:00.000Z' };
  await saveProfile(phone.db, { ...MINE, measurements: [corrected] });
  assert.deepEqual((await load((await relaunch(phone)).db)).profile, { ...MINE, measurements: [corrected] });
});

test('a save that fails halfway changes nothing', async () => {
  const phone = open('half.db');
  await prepare(phone.db);
  await saveProfile(phone.db, MINE);
  for (const bad of [{ ...waist, value: -1 }, { ...waist, obtained: 'guessed' as Saved['obtained'] }, { ...waist, unit: 'feet' as Saved['unit'] }])
    await assert.rejects(saveProfile(phone.db, { ...MINE, measurements: [{ ...chest, value: 45 }, bad] }));
  assert.deepEqual((await load(phone.db)).profile, MINE);
});

test('the sample person is remembered, and has no measurements to mistake for the user’s', async () => {
  const phone = open('sample.db');
  await prepare(phone.db);
  await saveProfile(phone.db, MINE);
  await saveProfile(phone.db, { kind: 'sample' });
  const next = await relaunch(phone);
  assert.deepEqual((await load(next.db)).profile, { kind: 'sample' });
  assert.deepEqual(next.raw.prepare('SELECT * FROM measurement').all(), []);
});

// --- Delete avatar and body data ---

/** The app's own folder on a phone, with a body in every place one can be. */
async function phoneWithBody(name: string) {
  mkdirSync(join(folder, name, 'document'), { recursive: true });
  const at = ({ place, name: inside }: (typeof BODY_FOLDERS)[number]) => join(folder, name, place, inside);
  const folders: Folder[] = BODY_FOLDERS.map((one) => ({
    get exists() {
      return existsSync(at(one));
    },
    delete: () => rmSync(at(one), { recursive: true }),
  }));
  for (const one of BODY_FOLDERS) {
    mkdirSync(join(at(one), 'nested'), { recursive: true });
    for (const file of ['avatar.usdz', 'nested/front.jpg']) writeFileSync(join(at(one), file), 'BODY-FILE');
  }
  writeFileSync(join(folder, name, 'cache', 'unrelated.txt'), 'not a body');
  const phone = open(join(name, 'document', 'miru.db'));
  await prepare(phone.db);
  await saveProfile(phone.db, { ...MINE, measurements: MEASURED });
  await saveOutfit(phone.db, OUTFIT);
  const files = () => readdirSync(join(folder, name), { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name));
  return { ...phone, folders, files };
}

/** Numbers and a date that can't turn up in a file by chance. */
const MARK = '2026-12-30T09:08:07.654Z';
const MEASURED: Saved[] = (['height', 'weight', 'chest', 'waist', 'hips', 'inseam'] as const).map((area, i) => ({ area, value: 61.137 + i, unit: area === 'weight' ? 'kg' : 'in', obtained: i % 2 ? 'estimated' : 'entered', editedAt: MARK }));
/** A number as SQLite writes it. */
const bytes = (value: number) => {
  const buffer = Buffer.alloc(8);
  buffer.writeDoubleBE(value);
  return buffer;
};
const MARKS = ['BODY-FILE', MARK, 'roomier', 'estimated', 'imperial', ...MEASURED.map(({ value }) => bytes(value))];
const count = (content: Buffer, mark: string | Buffer) => {
  let found = 0;
  for (let at = content.indexOf(mark); at >= 0; at = content.indexOf(mark, at + 1)) found++;
  return found;
};
/**
 * Everything about the body that can be found in these files' raw bytes, including space SQLite no longer uses. Words like
 * "roomier" are also in the layout of an empty database, so only what a brand-new one doesn't have counts.
 */
async function traces(files: string[]) {
  const fresh = open(`fresh-${files.length}-${Math.random()}.db`);
  await prepare(fresh.db);
  const empty = readFileSync(fresh.file);
  return files.flatMap((file) => {
    const content = readFileSync(file);
    return MARKS.filter((mark) => count(content, mark) > (file.endsWith('.db') ? count(empty, mark) : 0));
  });
}

test('after deleting, nothing body-related remains on the phone', async () => {
  const phone = await phoneWithBody('delete');
  // The check itself works: before deleting, it finds every trace, in the files and in the database.
  assert.deepEqual(new Set(await traces(phone.files())), new Set(MARKS));

  await deleteBody(phone.db, phone.folders);

  // Only the database and the unrelated file are left, and no byte of them mentions the body.
  assert.deepEqual(phone.files().map((file) => file.slice(join(folder, 'delete').length + 1)).sort(), ['cache/unrelated.txt', 'document/miru.db']);
  assert.deepEqual(await traces(phone.files()), []);

  // After a relaunch every table is empty, except the products, and those only say what they are and where they're sold.
  const next = await relaunch(phone);
  const tables = next.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name as string);
  assert.ok(tables.includes('profile') && tables.includes('measurement'));
  for (const table of tables) if (table !== 'outfit') assert.deepEqual(next.raw.prepare(`SELECT * FROM "${table}"`).all(), [], table);
  const [row, ...more] = next.raw.prepare('SELECT * FROM outfit').all();
  assert.deepEqual(Object.keys(row).filter((column) => row[column] !== null).sort(), ['id', 'pants_link', 'pants_product', 'shirt_link', 'shirt_product']);
  assert.deepEqual(more, []);
});

test('deleting keeps the saved products and their links', async () => {
  const phone = await phoneWithBody('links');
  await deleteBody(phone.db, phone.folders);
  const { profile, outfit } = await load((await relaunch(phone)).db);
  assert.equal(profile, null);
  assert.deepEqual(outfit, { shirt: { ...OUTFIT.shirt, size: null }, pants: { ...OUTFIT.pants, size: null }, preference: null });
  assert.deepEqual(outfit, withoutBody(OUTFIT)); // what the screen shows right away is what was saved
});

test('deleting takes the fit results with it, including any that are saved later', async () => {
  const phone = await phoneWithBody('results');
  const chart: Chart = {
    type: 'body', unit: 'in', garment: 'shirt', source: { kind: 'made-up', url: null, checkedOn: '2026-12-30' }, scope: { product: 'sample-shirt', market: 'US' }, sizes: ['M'],
    rows: [{ area: 'chest', label: 'Chest', landmark: 'around the chest, under the arms', dimension: 'circumference', values: { M: [60, 66] } }],
  };
  // Results are worked out from what is saved, so without a body there is no result.
  const result = async () => {
    const { profile } = await load(phone.db);
    return compareSizes({ chart, wearer: profile?.kind === 'mine' ? forSizing(profile.measurements) : [] });
  };
  assert.equal((await result()).overall, 'suggested');
  phone.raw.exec("CREATE TABLE fit_result (id INTEGER, size TEXT); INSERT INTO fit_result VALUES (1, 'SAVED-RESULT')");
  await deleteBody(phone.db, phone.folders);
  assert.deepEqual([(await result()).overall, (await result()).areas[0].user], ['insufficient', null]);
  assert.deepEqual(phone.raw.prepare('SELECT * FROM fit_result').all(), []);
  assert.ok(!readFileSync(phone.file).includes('SAVED-RESULT'));
});

test('if a file can’t be deleted, it says so and keeps the profile, so it can be tried again', async () => {
  const phone = await phoneWithBody('stuck');
  const stuck = [{ exists: true, delete: () => {} }];
  await assert.rejects(deleteBody(phone.db, stuck), /could not be deleted/);
  assert.equal((await load(phone.db)).profile?.kind, 'mine');
  await deleteBody(phone.db, phone.folders);
  await deleteBody(phone.db, phone.folders); // nothing left is fine too
  assert.deepEqual(await traces(phone.files()), []);
});

test('an older file on the phone is updated without losing anything', async () => {
  const phone = open('older.db');
  phone.raw.exec(`
    CREATE TABLE profile (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, units TEXT NOT NULL);
    CREATE TABLE measurement (area TEXT PRIMARY KEY, value REAL NOT NULL, unit TEXT NOT NULL, obtained TEXT NOT NULL, edited_at TEXT NOT NULL);
    CREATE TABLE outfit (id INTEGER PRIMARY KEY, shirt_product TEXT NOT NULL, shirt_size TEXT NOT NULL, pants_product TEXT NOT NULL, pants_size TEXT NOT NULL, preference TEXT);
    INSERT INTO profile VALUES (1, 'mine', 'imperial');
    INSERT INTO measurement VALUES ('chest', 38.75, 'in', 'entered', '2026-12-30T10:00:00.000Z');
    INSERT INTO outfit VALUES (1, 'sample-shirt', 'L', 'sample-pants', 'M', 'roomier');
    PRAGMA user_version = 1;
  `);
  await prepare(phone.db);
  assert.deepEqual(await load(phone.db), { profile: { ...MINE, measurements: [chest] }, outfit: { shirt: { ...OUTFIT.shirt, link: null }, pants: { ...OUTFIT.pants, link: null }, preference: 'roomier' } });
});

test('only one place in the app opens files or databases, so nothing can be kept where deleting won’t look', () => {
  const src = new URL('../', import.meta.url);
  const found = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.') && /from 'expo-(file-system|sqlite|secure-store)|localStorage|kv-store|AsyncStorage/.test(readFileSync(new URL(name, src), 'utf8').replace(/^import type .*$/gm, '')));
  assert.deepEqual(found, ['lib/saved.tsx']);
});

test('data from a newer version of the app is left alone', async () => {
  const phone = open('newer.db');
  phone.raw.exec('PRAGMA user_version = 99');
  await assert.rejects(prepare(phone.db), /newer version/);
  assert.equal(phone.raw.prepare('PRAGMA user_version').get()!.user_version, 99);
});

test('neither body data nor the store can reach the network or a log', () => {
  for (const name of ['body.ts', 'store.ts', 'saved.tsx']) assert.doesNotMatch(readFileSync(new URL(name, import.meta.url), 'utf8'), /fetch\(|https?:|supabase|XMLHttp|WebSocket|console\./i, name);
});
