/**
 * Makes room inside a jacket for everything worn under it. Nothing can then come through the cloth, whatever is worn.
 *
 * Triangles the jacket always covers are left out. What an open front lets you see is pressed inside it.
 */

/** Saved with each jacket, in centimetres. Lists run by height; `room` also by direction, all the way round. */
export type Room = {
  hide: Record<'closed' | 'open', { y: number[]; z: number[]; edge: number[]; room: number[][] }>;
  /** Shoulder, elbow and wrist of each arm. */
  arms: number[][][];
};
type Shape = { position: ArrayLike<number>; index: ArrayLike<number> };

const TURN = 2 * Math.PI;
const EDGE = 3; // how far inside the jacket's edges things stay visible

/** How far along a bone a point is, how long the bone is, and the point's distance from its middle line. */
function along([sx, sy, sz]: number[], [ex, ey, ez]: number[], x: number, y: number, z: number) {
  const [dx, dy, dz] = [ex - sx, ey - sy, ez - sz];
  const length = Math.hypot(dx, dy, dz);
  const at = ((x - sx) * dx + (y - sy) * dy + (z - sz) * dz) / length;
  const k = at / length;
  return { at, length, away: Math.hypot(x - sx - dx * k, y - sy - dy * k, z - sz - dz * k) };
}

export function inside({ position, index }: Shape, { hide, arms }: Room, open: boolean) {
  const { y: ys, z: zs, edge, room } = hide[open ? 'open' : 'closed'];
  const rows = ys.length;
  const step = ys[1] - ys[0];
  const around = room[0].length;
  const count = position.length / 3;
  const covered = new Uint8Array(count);
  const moved = Float32Array.from(position);

  for (let i = 0; i < count; i++) {
    const x = position[3 * i] * 100;
    const y = position[3 * i + 1] * 100;
    const z = position[3 * i + 2] * 100;
    let hand = false;
    for (const [shoulder, elbow, wrist] of arms) {
      if (x * shoulder[0] < 0) continue; // the other arm
      const upper = along(shoulder, elbow, x, y, z);
      const lower = along(elbow, wrist, x, y, z);
      if ((upper.at > 0 && upper.at <= upper.length + 2 && upper.away < 13) || (lower.at > -2 && lower.at < lower.length - 3 && lower.away < 11)) covered[i] = 1;
      if (lower.at >= lower.length - 3 && lower.away < 14) hand = true;
    }
    const height = (y - ys[0]) / step;
    if (covered[i] || hand || height < 0 || height > rows - 1) continue;

    // Where the cloth is at this height and in this direction.
    const row = Math.min(Math.floor(height), rows - 2);
    const up = height - row;
    const between = (list: number[]) => list[row] * (1 - up) + list[row + 1] * up;
    const middle = between(zs);
    const out = Math.hypot(x, z - middle);
    const angle = Math.atan2(x, z - middle);
    const direction = ((angle + Math.PI) / TURN) * around;
    const a = Math.floor(direction) % around;
    const b = (a + 1) % around;
    const part = direction - Math.floor(direction);
    const at = (list: number[]) => list[a] * (1 - part) + list[b] * part;
    const cloth = at(room[row]) * (1 - up) + at(room[row + 1]) * up;
    const front = between(edge);

    if (Math.abs(angle) < front - 0.12) continue; // in the opening
    // Closed, everything behind the front edge goes. Open, you can see in as far as the sides.
    const seen = (open ? Math.max(1.9, front) : front) + EDGE / Math.max(out, 4);
    if (y > ys[0] + EDGE && y < ys[rows - 1] - 2 && out < cloth + 12 && Math.abs(angle) > seen) {
      covered[i] = 1;
      continue;
    }
    const most = Math.max(cloth - 0.5, 1);
    if (out > most) {
      moved[3 * i] = ((x / out) * most) / 100;
      moved[3 * i + 2] = (middle + ((z - middle) / out) * most) / 100;
    }
  }

  const kept: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    if (!(covered[a] && covered[b] && covered[c])) kept.push(a, b, c);
  }
  return { position: moved, index: Uint32Array.from(kept) };
}
