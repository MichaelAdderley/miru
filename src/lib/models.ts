import { Directory, File, Paths } from 'expo-file-system';

import { fileLink } from './jobs';

const folder = () => new Directory(Paths.cache, 'models');

/** Downloads a 3D file once and keeps it on the phone, so it opens instantly and without internet next time. */
export async function localModel(path: string): Promise<string> {
  const directory = folder();
  directory.create({ idempotent: true, intermediates: true });
  const file = new File(directory, path.split('/').pop()!);
  if (file.exists && file.size) return file.uri;
  // Saved under another name first, so a half-finished download is never opened.
  const partial = new File(directory, `${file.name}.part`);
  await File.downloadFileAsync(await fileLink(path), partial, { idempotent: true });
  await partial.move(file);
  return file.uri;
}

/** 3D bodies are private, so they leave the phone when the person signs out. */
export function forgetModels() {
  const directory = folder();
  if (directory.exists) directory.delete();
}
