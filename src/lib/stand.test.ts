import assert from 'node:assert/strict';
import { test } from 'node:test';

import { stand } from './stand.ts';

/** A pair of upright pipes, one for each leg, 10 cm to each side. Sizes in cm. */
function pipes(radius: number, low: number, high: number) {
  const position: number[] = [];
  const index: number[] = [];
  for (const side of [1, -1]) {
    for (let y = low; y <= high; y += 1) {
      for (let k = 0; k < 24; k++) {
        const angle = (k / 24) * 2 * Math.PI;
        const at = position.length / 3;
        position.push((10 * side + radius * Math.sin(angle)) / 100, y / 100, (radius * Math.cos(angle)) / 100);
        if (y + 1 <= high) index.push(at, at + 1, at + 24);
      }
    }
  }
  return { position, index };
}
const FIT = { lift: 4, knee: 45 };
const drawn = ({ position, index }: { position: Float32Array; index: Uint32Array }) => [...index].map((i) => position[3 * i + 1] * 100);
const widest = (points: Float32Array, low: number, high: number) => {
  let far = 0;
  for (let i = 0; i < points.length; i += 3) if (points[i] > 0 && points[i + 1] * 100 >= low && points[i + 1] * 100 <= high) far = Math.max(far, Math.hypot(points[i] * 100 - 10, points[i + 2] * 100));
  return far;
};
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.05, `${a} is not ${b}`);

test('the look goes up by the heel, and the shoes bring their own lower legs', () => {
  const body = pipes(5, 0, 100);
  const look = stand({ body, shirt: pipes(8, 90, 95), shoes: pipes(6, 0, 10), feet: pipes(5, 5, 45) }, FIT);
  near(Math.min(...drawn(look.shirt)), 94);
  assert.ok(Math.min(...drawn(look.body)) >= 48.9); // the knee, 4 cm up
  near(Math.min(...drawn(look.shoes)), 0);
  near(Math.min(...drawn(look.feet)), 5);
  assert.equal(body.position[1], 0); // the saved file stays as it was
});

test('pants fall over low shoes, which stay inside them', () => {
  const look = stand({ body: pipes(5, 0, 100), pants: pipes(7, 4, 100), shoes: pipes(9, 0, 15), feet: pipes(5, 5, 45) }, FIT);
  near(Math.min(...drawn(look.pants)), 8);
  assert.ok(widest(look.shoes.position, 8, 15) <= 6.45);
  near(widest(look.shoes.position, 0, 7), 9);
  assert.ok(Math.max(...drawn(look.feet)) < 15); // hidden skin is left out
});

test('pants go into tall boots', () => {
  const look = stand({ body: pipes(5, 0, 100), pants: pipes(12, 4, 100), shoes: pipes(7, 0, 38), feet: pipes(5, 5, 45) }, FIT);
  assert.ok(Math.min(...drawn(look.pants)) >= 32.9);
  assert.ok(widest(look.pants.position, 30, 38) <= 6.55);
  near(widest(look.pants.position, 60, 100), 12);
  assert.equal(look.feet.index.length, 0);
  assert.deepEqual([...look.shoes.index].length, pipes(7, 0, 38).index.length);
});

test('cropped pants that end above a tall boot stay as they are', () => {
  const pants = pipes(12, 50, 100);
  const look = stand({ body: pipes(5, 0, 100), pants, shoes: pipes(7, 0, 38), feet: pipes(5, 5, 45) }, FIT);
  assert.equal(look.pants.index.length, pants.index.length);
  assert.ok(look.feet.index.length > 0);
});
