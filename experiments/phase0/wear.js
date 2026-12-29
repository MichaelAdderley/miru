// Puts separate files together the way the app does (see src/lib/layers.ts).
// name: "file", "body~shirt~pants~in|out", or the same followed by "~jacket~open|closed" and then "~shoes". Use - for none.
import { Group, Mesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const kept = new Map();
const open = (n) => { if (!kept.has(n)) kept.set(n, new GLTFLoader().loadAsync(`/experiments/phase0/out/glb/${n}.glb?${Date.now()}`).then((f) => f.scene)); return kept.get(n); };
const meshes = (scene) => { const all = {}; scene.traverse((o) => { if (o.isMesh) { let a = o; while (a && !a.name) a = a.parent; all[a.name] = o; } }); return all; };

/**
 * Makes room for a jacket: triangles it always covers are left out, and what an open front lets you see is pressed inside it.
 * So nothing underneath can come through the cloth, whatever is worn. Distances are in cm.
 */
export function under(geometry, { hide, arms }, open, slack = 3) {
  const at = geometry.attributes.position, index = geometry.index, { y, z, edge, room } = hide, step = y[1] - y[0], n = y.length, around = room[0].length;
  const covered = new Uint8Array(at.count), moved = at.clone();
  for (let i = 0; i < at.count; i++) {
    const p = [at.getX(i) * 100, at.getY(i) * 100, at.getZ(i) * 100], f = (p[1] - y[0]) / step;
    let hand = false;
    for (const [a, b, c] of arms) {
      const seg = (s, e) => { const d = e.map((q, j) => q - s[j]), l = Math.hypot(...d), t = p.reduce((q, v, j) => q + (v - s[j]) * d[j], 0) / l; return [t, l, Math.hypot(...p.map((v, j) => v - s[j] - d[j] * t / l))]; };
      const [t1, l1, d1] = seg(a, b), [t2, l2, d2] = seg(b, c);
      if ((t1 > 0 && t1 <= l1 + 2 && d1 < 13) || (t2 > -2 && t2 < l2 - 3 && d2 < 11)) covered[i] = 1;
      if (t2 >= l2 - 3 && d2 < 14) hand = true;
    }
    if (covered[i] || hand || f < 0 || f > n - 1) continue;
    const k = Math.min(Math.floor(f), n - 2), w = f - k, mix = (a) => a[k] * (1 - w) + a[k + 1] * w;
    const mid = mix(z), dz = p[2] - mid, r = Math.hypot(p[0], dz), angle = Math.atan2(p[0], dz), g = (angle + Math.PI) / (2 * Math.PI) * around, j = Math.floor(g) % around, v = g - Math.floor(g);
    const cloth = mix(room.map((q) => q[j] * (1 - v) + q[(j + 1) % around] * v)), start = mix(edge);
    if (Math.abs(angle) < start - .12) continue;
    // Under a closed jacket everything past the front edge goes. Through an open one you can see in as far as the sides.
    if (p[1] > y[0] + slack && p[1] < y[n - 1] - 2 && r < cloth + 12 && Math.abs(angle) > (open ? Math.max(1.9, start) : start) + slack / Math.max(r, 4)) { covered[i] = 1; continue; }
    const most = Math.max(cloth - .5, 1);
    if (r > most) { moved.setX(i, p[0] * most / r / 100); moved.setZ(i, (mid + dz * most / r) / 100); }
  }
  const keep = [];
  for (let i = 0; i < index.count; i += 3) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (!t.every((v) => covered[v])) keep.push(...t); }
  const out = geometry.clone(); out.setAttribute('position', moved); out.setIndex(keep); return out;
}

export async function wear(name, room = true) {
  if (!name.includes('~')) return open(name);
  const [body, shirt, pants, state, jacket = '-', front = 'closed', shoes = '-'] = name.split('~'), own = meshes(await open(body)), look = new Group();
  if (shirt === '-') { if (jacket !== '-') delete own.shirt; } else own.shirt = meshes(await open(shirt)).shirt;
  const over = pants === '-' ? {} : meshes(await open(pants)), piece = (slot) => over[`${slot}-${state}`] ?? over[slot];
  const coat = jacket === '-' ? null : meshes(await open(jacket)), notes = coat?.['jacket-closed'].userData.hide ? coat['jacket-closed'].userData : coat?.['jacket-closed'].geometry.userData;
  for (const slot of ['body', 'shirt', 'pants']) {
    const shape = piece(slot) ?? own[slot], cloth = own[slot] ?? shape;
    if (!shape) continue;
    const m = new Mesh(coat && room ? under(shape.geometry, { hide: notes.hide[front], arms: notes.arms }, front === 'open') : shape.geometry, cloth.material); m.name = slot; look.add(m);
  }
  if (coat) { const m = new Mesh(coat[`jacket-${front}`].geometry, coat[`jacket-${front}`].material); m.name = 'jacket'; look.add(m); }
  return shoes === '-' ? look : step(look, meshes(await open(shoes)));
}

const kept_ = (geometry, keep) => { const at = geometry.attributes.position, index = geometry.index, out = []; for (let i = 0; i < index.count; i += 3) { const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (keep(t.map((v) => at.getY(v) * 100), t)) out.push(...t); } const g = geometry.clone(); g.setIndex(out); return g; };

/** How far a shape reaches from a leg's middle, all the way round, in the heights lo to hi. Heights and distances in cm. */
function ring(geometry, side, [cx, cz], lo, hi, around = 24, pick = Math.min) {
  const at = geometry.attributes.position, far = Array(around).fill(pick === Math.min ? Infinity : 0);
  for (let i = 0; i < at.count; i++) { const x = at.getX(i) * 100, y = at.getY(i) * 100, z = at.getZ(i) * 100; if (x * side <= 0 || y < lo || y > hi) continue; const a = Math.floor((Math.atan2(x - cx, z - cz) / (2 * Math.PI) + .5) * around) % around; far[a] = pick(far[a], Math.hypot(x - cx, z - cz)); }
  for (let n = 0; n < around; n++) for (let i = 0; i < around; i++) if (!isFinite(far[i]) || !far[i]) { const v = [far[(i + 1) % around], far[(i + around - 1) % around]].filter((q) => isFinite(q) && q); if (v.length) far[i] = Math.min(...v); }
  return (x, z) => { const g = (Math.atan2(x - cx, z - cz) / (2 * Math.PI) + .5) * around - .5, j = Math.floor(g), w = g - j; return far[(j + around) % around] * (1 - w) + far[(j + 1) % around] * w; };
}

/**
 * Stands the whole look in shoes. The body's own lower legs give way to the ones made for this shoe, and everything else goes up by the height of the heel.
 * Pants fall over low shoes. A tall boot goes over the pants.
 */
export function step(look, { shoes, feet }) {
  const notes = shoes.userData.lift !== undefined ? shoes.userData : shoes.geometry.userData, { lift, knee } = notes, up = new Group(), all = new Group(), up_ = lift / 100;
  for (const m of [...look.children]) { if (m.name === 'body') m.geometry = kept_(m.geometry, (y) => Math.max(...y) > knee + .02); up.add(m); }
  up.position.y = up_; all.add(up);
  const pants = up.children.find((m) => m.name === 'pants'), shoe = new Mesh(shoes.geometry.clone(), shoes.material), skin = new Mesh(feet.geometry, feet.material); shoe.name = 'shoes'; skin.name = 'feet'; all.add(shoe, skin);
  if (!pants) return all;
  const pp = pants.geometry.attributes.position, sp = shoe.geometry.attributes.position; let hem = Infinity, top = 0;
  for (let i = 0; i < pp.count; i++) hem = Math.min(hem, pp.getY(i) * 100 + lift);
  for (let i = 0; i < sp.count; i++) top = Math.max(top, sp.getY(i) * 100);
  const middle = (at, side, lo, hi, dy) => { let a = [1e9, 1e9], b = [-1e9, -1e9]; for (let i = 0; i < at.count; i++) { const p = [at.getX(i) * 100, at.getZ(i) * 100], y = at.getY(i) * 100 + dy; if (p[0] * side <= 0 || y < lo || y > hi) continue; a = a.map((v, j) => Math.min(v, p[j])); b = b.map((v, j) => Math.max(v, p[j])); } return a.map((v, j) => (v + b[j]) / 2); };
  if (top > 26 && hem < top - 4) { // tall boot: the pants go in
    const moved = pp.clone();
    for (const side of [1, -1]) {
      const mid = middle(sp, side, top - 6, top, 0), room = ring(shoe.geometry, side, mid, top - 6, top - 1);
      for (let i = 0; i < pp.count; i++) { const x = pp.getX(i) * 100, y = pp.getY(i) * 100 + lift, z = pp.getZ(i) * 100; if (x * side <= 0 || y > top + 10) continue; const r = Math.hypot(x - mid[0], z - mid[1]), t = Math.max(0, (y - top) / 10), most = room(x, z) - .5 + t * t * (3 - 2 * t) * 14; if (r > most) { moved.setX(i, (mid[0] + (x - mid[0]) * most / r) / 100); moved.setZ(i, (mid[1] + (z - mid[1]) * most / r) / 100); } }
    }
    pants.geometry = kept_(pants.geometry, (y) => Math.max(...y) + lift > top - 4); pants.geometry.setAttribute('position', moved);
    skin.geometry = kept_(skin.geometry, () => false);
  } else {
    const moved = sp.clone();
    for (const side of [1, -1]) { // whatever part of the shoe is above the hem stays inside the pants
      const mid = middle(pp, side, hem, hem + 6, lift), edge = pants.geometry.clone().translate(0, up_, 0), rooms = [0, 3, 6, 9, 12, 15, 18].map((a) => ring(edge, side, mid, hem + a - 1.5, hem + a + 1.5));
      for (let i = 0; i < sp.count; i++) { const x = sp.getX(i) * 100, y = sp.getY(i) * 100, z = sp.getZ(i) * 100; if (x * side <= 0 || y < hem - .3) continue; const r = Math.hypot(x - mid[0], z - mid[1]), k = Math.min(6, Math.max(0, Math.round((y - hem) / 3))), most = Math.max(rooms[k](x, z) - .6, 2); if (r > most) { moved.setX(i, (mid[0] + (x - mid[0]) * most / r) / 100); moved.setZ(i, (mid[1] + (z - mid[1]) * most / r) / 100); } }
    }
    shoe.geometry.setAttribute('position', moved);
    skin.geometry = kept_(skin.geometry, (y) => Math.min(...y) < hem + 5);
  }
  return all;
}
