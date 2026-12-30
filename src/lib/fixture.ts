import { Asset } from 'expo-asset';

import outfit from '../../assets/fixtures/outfit.json';
import { findChart, type Chart, type Measurement } from './fit';
import { garmentChart, type Item } from './outfit';

/** `EXPO_PUBLIC_VIEWER=three` brings back the older three.js viewer, to compare the two. */
export const OLD_VIEWER = process.env.EXPO_PUBLIC_VIEWER === 'three';

export const shirt = outfit.shirt as Item;
export const pants = outfit.pants as Item;

/** The made-up person the sample avatar is built from. Not the person holding the phone. */
export const wearer = outfit.wearer as Measurement[];
/** The shirt's two charts: the body each size is meant for, and the finished garment. They are never mixed. */
export const bodyChart = findChart(outfit.bodyCharts as unknown as Chart[], 'body', { product: shirt.id, market: shirt.market, colorway: shirt.colorway });
export const shirtChart = garmentChart(shirt, 'shirt');

/** The files from experiments/phase0/make_fixtures.py, named as in outfit.json. Each viewer opens its own kind. */
const MODULES: Record<string, number> = OLD_VIEWER
  ? {
      avatar: require('../../assets/fixtures/avatar.glb'),
      'shirt-m': require('../../assets/fixtures/shirt-m.glb'),
      'shirt-l': require('../../assets/fixtures/shirt-l.glb'),
      'pants-m': require('../../assets/fixtures/pants-m.glb'),
    }
  : {
      avatar: require('../../assets/fixtures/avatar.usdz'),
      'shirt-m': require('../../assets/fixtures/shirt-m.usdz'),
      'shirt-l': require('../../assets/fixtures/shirt-l.usdz'),
      'pants-m': require('../../assets/fixtures/pants-m.usdz'),
    };

export type Files = { avatar: string; shirt: Record<string, string>; pants: Record<string, string> };

/** Where a bundled file is on this phone. In a development build it comes from the Mac first. */
async function local(name: string) {
  const { localUri } = await Asset.fromModule(MODULES[name]).downloadAsync();
  if (!localUri) throw new Error(`${name} has no place on this phone`);
  return localUri;
}

const everySize = async ({ sizes }: Item) => Object.fromEntries(await Promise.all(sizes.map(async ({ label, file }) => [label, await local(file)])));

export async function openFiles(): Promise<Files> {
  const [avatar, shirtFiles, pantsFiles] = await Promise.all([local('avatar'), everySize(shirt), everySize(pants)]);
  return { avatar, shirt: shirtFiles, pants: pantsFiles };
}
