import { useCallback, useEffect, useRef, useState } from 'react';

import { supabase } from './supabase';

export type Slot = 'jacket' | 'shirt' | 'pants' | 'shoes';
export type Item = {
  id: string;
  slot: Slot;
  title: string | null;
  store: string | null;
  price: string | null;
  color: string | null;
  image_url: string | null;
  /** Which shape of the shoes is shown. Null when there is only one, and for everything else. */
  made_from: 'photo' | 'standard' | null;
  /** The item's own 3D file, and the body it was shaped for. */
  layer: { avatar_id: string; model_path: string } | undefined;
};
export type Avatar = { id: string; model_path: string };
/** `tucked` means the shirt is tucked into the pants. `jacket_open` is false while no jacket is worn. */
export type Look = { garments: string[]; tucked: boolean; jacket_open: boolean };
export type Outfit = Look & { id: string; created_at: string };
export type Saved = { avatar: Avatar | null; items: Item[]; wearing: string[]; tucked: boolean; jacket_open: boolean; outfits: Outfit[] };

const NOT_SAVED = "We couldn't save that. Check your internet and try again.";

/** The person's body, items and outfits. Loads again whenever `version` changes. */
export function useSaved(userId: string, version: string) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const changes = useRef(0);
  const [again, setAgain] = useState(0);

  const load = useCallback(async () => {
    const started = changes.current;
    const [avatars, layers, garments, profile, outfits] = await Promise.all([
      supabase.from('avatars').select('id,model_path').eq('status', 'approved'),
      supabase.from('try_ons').select('garment_id,avatar_id,model_path').order('created_at', { ascending: false }).limit(200),
      supabase.from('garments').select('id,slot,title,store,price,color,image_url,made_from').order('created_at', { ascending: false }).limit(200),
      supabase.from('profiles').select('wearing,tucked,jacket_open').eq('user_id', userId),
      supabase.from('outfits').select('id,garments,tucked,jacket_open,created_at').order('created_at', { ascending: false }).limit(100),
    ]);
    if (avatars.error || layers.error || garments.error || profile.error || outfits.error) return false;
    if (changes.current !== started) return false; // something was changed while this loaded, so it may be out of date
    const byItem = new Map(layers.data.map(({ garment_id, ...layer }) => [garment_id, layer]));
    setSaved({
      avatar: avatars.data[0] ?? null,
      items: garments.data.map((item) => ({ ...item, layer: byItem.get(item.id) }) as Item),
      wearing: profile.data[0]?.wearing ?? [],
      tucked: profile.data[0]?.tucked ?? false,
      jacket_open: profile.data[0]?.jacket_open ?? false,
      outfits: outfits.data as Outfit[],
    });
    return true;
  }, [userId]);

  useEffect(() => {
    let open = true;
    let timer = setTimeout(async function attempt() {
      if (!(await load()) && open) timer = setTimeout(attempt, 3000);
    }, 0);
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, [load, version, again]);

  /** Shows a change at once, then saves it. If saving fails, the last saved state comes back. */
  const change = async (next: Partial<Saved>, save: () => PromiseLike<{ error: unknown }>) => {
    changes.current += 1;
    setMessage(null);
    setSaved((now) => now && { ...now, ...next });
    const { error } = await save();
    changes.current += 1;
    if (error) setMessage(NOT_SAVED);
    setAgain((n) => n + 1);
  };

  return {
    saved,
    message,
    /** Leaves out what stays the same. */
    wear: (next: Partial<Pick<Saved, 'wearing' | 'tucked' | 'jacket_open'>>) => change(next, () => supabase.from('profiles').update(next).eq('user_id', userId)),
    /** Switches shoes between the shape from their photo and the standard one. */
    reshape: (id: string, made_from: 'photo' | 'standard') =>
      change({ items: saved?.items.map((item) => (item.id === id ? { ...item, made_from } : item)) }, () => supabase.from('garments').update({ made_from }).eq('id', id)),
    saveOutfit: (look: Look) => change({}, () => supabase.from('outfits').insert(look)),
    deleteOutfit: (id: string) =>
      change({ outfits: saved?.outfits.filter((outfit) => outfit.id !== id) }, () => supabase.from('outfits').delete().eq('id', id)),
  };
}

/** What is worn after putting an item on: it replaces whatever was in its slot. */
export const putOn = (worn: Item[], item: Item) => [...worn.filter((other) => other.slot !== item.slot), item].map((each) => each.id);

export const sameLook = (a: Look, b: Look) => a.tucked === b.tucked && a.jacket_open === b.jacket_open && a.garments.length === b.garments.length && a.garments.every((id) => b.garments.includes(id));
