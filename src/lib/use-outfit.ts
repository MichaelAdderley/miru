import type { Preference } from './fit';
import { pants, shirt } from './fixture';
import { savedSize } from './outfit';
import { useSaved } from './saved';

/** The pants come in one size. */
export const PANTS = pants.sizes[0].label;

/** The size on the mannequin and the preferred fit, kept on the phone. */
export function useOutfit() {
  const { outfit, keepOutfit } = useSaved();
  const size = savedSize(shirt, outfit?.shirt);
  const preference = outfit?.preference ?? null;
  const keep = (change: { size?: string; preference?: Preference }) =>
    keepOutfit({
      shirt: { product: shirt.id, link: shirt.link, size: change.size ?? size },
      pants: { product: pants.id, link: pants.link, size: PANTS },
      preference: change.preference === undefined ? preference : change.preference,
    });
  return { size, preference, keep };
}
