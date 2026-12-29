/**
 * Stands the whole look in a pair of shoes.
 *
 * A shoe file brings its own lower legs, already bent for the heel, so the body gives way below the knee and everything
 * worn goes up by the height of the heel. Pants fall over low shoes, and go into tall boots.
 */
type Shape = { position: ArrayLike<number>; index: ArrayLike<number> };
type Moved = { position: Float32Array; index: Uint32Array };
/** Saved with each pair, in centimetres: how far the body goes up, and where the shoe's own legs take over. */
export type Fit = { lift: number; knee: number };

const TALL = 26; // boots higher than this go over the pants
const AROUND = 24;

function keep({ index }: Shape, wanted: (a: number, b: number, c: number) => boolean) {
  const kept: number[] = [];
  for (let i = 0; i < index.length; i += 3) if (wanted(index[i], index[i + 1], index[i + 2])) kept.push(index[i], index[i + 1], index[i + 2]);
  return Uint32Array.from(kept);
}

/** The middle of one leg between two heights, as [x, z]. */
function middle(points: ArrayLike<number>, side: number, low: number, high: number) {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 3) {
    const y = points[i + 1] * 100;
    if (points[i] * side <= 0 || y < low || y > high) continue;
    x0 = Math.min(x0, points[i]);
    x1 = Math.max(x1, points[i]);
    z0 = Math.min(z0, points[i + 2]);
    z1 = Math.max(z1, points[i + 2]);
  }
  return [(x0 + x1) * 50, (z0 + z1) * 50];
}

/** How much room there is inside a shape, in every direction from the leg's middle, between two heights. */
function room(points: ArrayLike<number>, side: number, [cx, cz]: number[], low: number, high: number) {
  const near: number[] = Array(AROUND).fill(Infinity);
  for (let i = 0; i < points.length; i += 3) {
    const y = points[i + 1] * 100;
    if (points[i] * side <= 0 || y < low || y > high) continue;
    const [x, z] = [points[i] * 100 - cx, points[i + 2] * 100 - cz];
    const at = Math.floor((Math.atan2(x, z) / (2 * Math.PI) + 0.5) * AROUND) % AROUND;
    near[at] = Math.min(near[at], Math.hypot(x, z));
  }
  // Directions without a point take the nearest neighbour's.
  for (let round = 0; round < AROUND && near.includes(Infinity); round++) {
    const before = [...near];
    before.forEach((far, i) => {
      if (far === Infinity) near[i] = Math.min(before[(i + 1) % AROUND], before[(i + AROUND - 1) % AROUND]);
    });
  }
  return (x: number, z: number) => {
    const at = (Math.atan2(x - cx, z - cz) / (2 * Math.PI) + 0.5) * AROUND - 0.5;
    const from = Math.floor(at);
    const part = at - from;
    return near[(from + AROUND) % AROUND] * (1 - part) + near[(from + 1) % AROUND] * part;
  };
}

/** Moves points in towards the leg's middle until they fit in the room there. */
function squeeze(points: Float32Array, side: number, [cx, cz]: number[], most: (x: number, y: number, z: number) => number) {
  for (let i = 0; i < points.length; i += 3) {
    const [x, y, z] = [points[i] * 100, points[i + 1] * 100, points[i + 2] * 100];
    if (x * side <= 0) continue;
    const out = Math.hypot(x - cx, z - cz);
    const limit = most(x, y, z);
    if (out <= limit) continue;
    points[i] = (cx + ((x - cx) * limit) / out) / 100;
    points[i + 2] = (cz + ((z - cz) * limit) / out) / 100;
  }
}

function heights(points: ArrayLike<number>) {
  let [low, high] = [Infinity, -Infinity];
  for (let i = 1; i < points.length; i += 3) {
    low = Math.min(low, points[i]);
    high = Math.max(high, points[i]);
  }
  return [low * 100, high * 100];
}

/** Takes each worn piece by its slot, including the shoes and their feet, and returns them all in place. */
export function stand(look: Record<string, Shape>, { lift, knee }: Fit): Record<string, Moved> {
  const made: Record<string, Moved> = {};
  for (const [slot, shape] of Object.entries(look)) {
    const position = Float32Array.from(shape.position);
    const own = slot === 'shoes' || slot === 'feet';
    if (!own) for (let i = 1; i < position.length; i += 3) position[i] += lift / 100;
    made[slot] = { position, index: Uint32Array.from(shape.index) };
  }
  const { body, pants, shoes, feet } = made;
  const above = (points: ArrayLike<number>, height: number) => (a: number, b: number, c: number) => Math.max(points[3 * a + 1], points[3 * b + 1], points[3 * c + 1]) * 100 > height;
  body.index = keep(body, above(body.position, knee + lift + 0.02));
  if (!pants) return made;

  const [hem] = heights(pants.position);
  const [, top] = heights(shoes.position);
  if (top > TALL && hem < top - 4) {
    for (const side of [1, -1]) {
      const centre = middle(shoes.position, side, top - 6, top);
      const inside = room(shoes.position, side, centre, top - 6, top - 1);
      squeeze(pants.position, side, centre, (x, y, z) => {
        if (y > top + 10) return Infinity;
        const up = Math.max(0, (y - top) / 10); // the pants widen again above the boot
        return inside(x, z) - 0.5 + up * up * (3 - 2 * up) * 14;
      });
    }
    pants.index = keep(pants, above(pants.position, top - 4));
    feet.index = new Uint32Array(0);
  } else {
    for (const side of [1, -1]) {
      const centre = middle(pants.position, side, hem, hem + 6);
      const levels = [0, 3, 6, 9, 12, 15, 18].map((up) => room(pants.position, side, centre, hem + up - 1.5, hem + up + 1.5));
      // Whatever part of the shoe is above the hem stays inside the pants.
      squeeze(shoes.position, side, centre, (x, y, z) => {
        if (y < hem - 0.3) return Infinity;
        return Math.max(levels[Math.min(6, Math.max(0, Math.round((y - hem) / 3)))](x, z) - 0.6, 2);
      });
    }
    const points = feet.position;
    feet.index = keep(feet, (a, b, c) => Math.min(points[3 * a + 1], points[3 * b + 1], points[3 * c + 1]) * 100 < hem + 5);
  }
  return made;
}
