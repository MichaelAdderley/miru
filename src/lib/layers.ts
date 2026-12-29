/**
 * Works out what to draw from the body and the items on it.
 *
 * Each item has its own 3D file, holding named pieces. An item can also change the ones under it: a pants file holds the
 * body without the legs it covers, and a T-shirt's shape both tucked in ("shirt-in") and hanging over it ("shirt-out").
 * The shape then comes from the outer file, and the cloth from the item's own, so swapping and tucking need no new files.
 * A jacket file holds it closed and open, and how much room is inside (see inside.ts). A shoe file holds the pair made from
 * the photo and a standard one, each with the feet that go in it (see stand.ts).
 */
type File<Piece> = { slot: string; pieces: Map<string, Piece> };
/** Whether the shirt is tucked in, whether the jacket is open, and whether the shoes have their standard shape. */
export type Worn = { tucked: boolean; open: boolean; standard: boolean };

const ORDER = ['body', 'shirt', 'pants', 'jacket', 'shoes'];
const slotOf = (name: string) => name.replace(/-(in|out|open|closed|photo|standard)$/, '');

export function assemble<Piece>(files: File<Piece>[], { tucked, open, standard }: Worn) {
  const state = (slot: string) => (slot === 'shoes' || slot === 'feet' ? (standard ? 'standard' : 'photo') : slot === 'jacket' ? (open ? 'open' : 'closed') : tucked ? 'in' : 'out');
  const inside = [...files].sort((a, b) => ORDER.indexOf(a.slot) - ORDER.indexOf(b.slot));
  // The body's file comes with a plain T-shirt, which makes way for a real one.
  const slots = new Set(inside.flatMap((file) => [...file.pieces.keys()].map(slotOf)));
  return [...slots].map((slot) => {
    const shape = inside.map((file) => file.pieces.get(`${slot}-${state(slot)}`) ?? file.pieces.get(slot) ?? file.pieces.get(`${slot}-standard`)).findLast((piece) => piece !== undefined)!;
    const own = inside.find((file) => file.slot === slot) ?? inside[0];
    // Each pair of shoes has colors of its own. Everything else has one cloth, whatever its shape.
    const cloth = slot === 'shoes' ? shape : [...own.pieces].find(([piece]) => slotOf(piece) === slot)?.[1] ?? shape;
    return { slot, shape, cloth };
  });
}
