import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inside, type Room } from './inside.ts';

// A jacket shaped like a pipe with a 20 cm radius, from 100 to 140 cm high. Open, its front edges are half a radian to each side.
const ys = Array.from({ length: 21 }, (_, i) => 100 + 2 * i);
const side = (edge: number) => ({ y: ys, z: ys.map(() => 0), edge: ys.map(() => edge), room: ys.map(() => Array(36).fill(20)) });
const jacket: Room = { hide: { closed: side(0), open: side(0.5) }, arms: [[[20, 135, 0], [45, 135, 0], [70, 135, 0]], [[-20, 135, 0], [-45, 135, 0], [-70, 135, 0]]] };

/** One tiny triangle at an angle from the front (in radians), a distance from the middle and a height (in cm). */
function put(angle: number, out: number, y: number, open: boolean) {
  const point = [(Math.sin(angle) * out) / 100, y / 100, (Math.cos(angle) * out) / 100];
  const { position, index } = inside({ position: [...point, ...point, ...point], index: [0, 1, 2] }, jacket, open);
  return index.length ? Math.round(Math.hypot(position[0], position[2]) * 1000) / 10 : 'left out';
}

test('a closed jacket leaves out what it covers, and keeps the rest', () => {
  assert.equal(put(1, 25, 120, false), 'left out');
  assert.equal(put(Math.PI, 15, 120, false), 'left out');
  assert.equal(put(1, 25, 90, false), 25); // below the hem
  assert.equal(put(1, 25, 145, false), 25); // above the collar
});

test('what shows near an edge is pressed inside the cloth', () => {
  assert.equal(put(1, 25, 101, false), 19.5);
  assert.equal(put(1, 15, 101, false), 15);
});

test('an open jacket shows what is in its opening, and presses the sides inside', () => {
  assert.equal(put(0, 25, 120, true), 25);
  assert.equal(put(1, 25, 120, true), 19.5);
  assert.equal(put(Math.PI, 25, 120, true), 'left out');
});

test('sleeves cover the arms but not the hands', () => {
  const at = (x: number) => inside({ position: Array(3).fill([x / 100, 1.35, 0]).flat(), index: [0, 1, 2] }, jacket, false).index.length;
  assert.deepEqual([at(40), at(-60), at(72), at(-72)], [0, 0, 3, 3]);
});
