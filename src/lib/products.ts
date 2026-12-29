import { FunctionsHttpError } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { reportError } from './errors';
import { MESSAGES, type ShoeStyle } from './jobs';
import { supabase } from './supabase';

export type Product = {
  source_url: string;
  store: string;
  title: string;
  /** A guess from the name. Null when it gives nothing away. */
  kind: 'shirt' | 'pants' | 'jacket' | 'shoes' | 'other' | null;
  length: 'full' | 'cropped';
  /** The kind of shoe, if it is one. */
  style: ShoeStyle;
  price: string;
  colors: { name: string; photo: string }[];
  photos: { url: string; alt: string }[];
};

/** The item behind a link, or a message to show. */
export async function findProduct(url: string): Promise<Product | string> {
  const { data, error } = await supabase.functions.invoke('product', { body: { url }, timeout: 30_000 });
  if (!error) return data as Product;
  if (error instanceof FunctionsHttpError) {
    const { code } = await error.context.json().catch(() => ({ code: '' }));
    if (MESSAGES[code]) return MESSAGES[code];
    void reportError(error);
    return 'Something went wrong. Try again.';
  }
  return "We couldn't connect. Check your internet and try again.";
}

/** Lets the person pick a photo. Returns a fresh copy on the phone, or null if they changed their mind. */
export async function pickPhoto(): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
  if (picked.canceled) return null;
  const [photo] = picked.assets;
  // Saving a fresh copy also removes the location and other details stored inside the photo.
  const context = ImageManipulator.manipulate(photo.uri);
  if (Math.max(photo.width, photo.height) > 1600) context.resize(photo.width >= photo.height ? { width: 1600 } : { height: 1600 });
  return (await (await context.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.9 })).uri;
}

/** Uploads a picked photo privately. Returns its path. */
export async function uploadPhoto(userId: string, uri: string): Promise<string> {
  const path = `${userId}/${Crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from('garments').upload(path, await new File(uri).arrayBuffer(), { contentType: 'image/jpeg' });
  if (error) throw error;
  return path;
}

export function forgetPhoto(uri: string) {
  const file = new File(uri);
  if (file.exists) file.delete();
}
