import { Directory, Paths } from 'expo-file-system';
import { openDatabaseAsync } from 'expo-sqlite';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';

import { BODY_FOLDERS, deleteBody, load, prepare, saveOutfit, saveProfile, withoutBody, type Db, type Everything, type Outfit, type Profile } from './store';

type Value = Everything & {
  /** The last outfit change couldn't be written, so it would be lost after closing the app. */
  outfitUnsaved: boolean;
  /** The avatar and body data were just deleted. Shown on the start screen until the next choice. */
  deleted: boolean;
  keepProfile: (profile: Profile) => Promise<void>;
  keepOutfit: (outfit: Outfit) => void;
  forgetBody: () => Promise<void>;
};
const Context = createContext<Value | null>(null);

export function useSaved(): Value {
  const value = use(Context);
  if (!value) throw new Error('useSaved needs SavedProvider');
  return value;
}

/** What is on the phone, or `failed`. A failure is never treated as a first launch, because that would hide saved data. */
export function useOpenStore() {
  const [attempt, setAttempt] = useState(0);
  const [store, setStore] = useState<{ db: Db; found: Everything } | 'failed' | null>(null);
  useEffect(() => {
    let current = true;
    (async () => {
      const db = await openDatabaseAsync('miru.db');
      await prepare(db);
      return { db, found: await load(db) };
    })().then((opened) => current && setStore(opened), () => current && setStore('failed'));
    return () => {
      current = false;
    };
  }, [attempt]);
  const retry = useCallback(() => {
    setStore(null);
    setAttempt((now) => now + 1);
  }, []);
  return { store, retry };
}

export function SavedProvider({ db, found, children }: PropsWithChildren<{ db: Db; found: Everything }>) {
  const [now, setNow] = useState({ ...found, outfitUnsaved: false, deleted: false });
  const last = useRef<Promise<unknown>>(Promise.resolve());

  const value = useMemo<Value>(() => {
    // One write at a time, in order, so quick taps can't leave an older choice saved.
    const write = (work: () => Promise<void>) => {
      const next = last.current.then(work);
      last.current = next.catch(() => {});
      return next;
    };
    return {
      ...now,
      keepProfile: async (profile) => {
        await write(() => saveProfile(db, profile));
        setNow((before) => ({ ...before, profile, deleted: false }));
      },
      keepOutfit: (outfit) => {
        setNow((before) => ({ ...before, outfit }));
        const done = (outfitUnsaved: boolean) => setNow((before) => (before.outfitUnsaved === outfitUnsaved ? before : { ...before, outfitUnsaved }));
        write(() => saveOutfit(db, outfit)).then(() => done(false), () => done(true));
      },
      forgetBody: async () => {
        await write(() => deleteBody(db, BODY_FOLDERS.map(({ place, name }) => new Directory(Paths[place], name))));
        setNow((before) => ({ ...before, profile: null, outfit: before.outfit && withoutBody(before.outfit), deleted: true }));
      },
    };
  }, [db, now]);
  return <Context value={value}>{children}</Context>;
}
