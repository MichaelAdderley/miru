"""Pants for any fitted body: shape and leg width from the photo, artwork flattened leg by leg."""
import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage
from scipy.spatial import ConvexHull
from trimesh.visual.material import PBRMaterial
from trimesh.visual.texture import TextureVisuals
from shirt import _smooth_matrix

TEX = 1024
STEPS = 200  # rows in a width profile: waist 0, crotch 1, hem 2


ROOM = 1.15  # pants are cut larger than the hips they go on


def radius_table(points, centre, ys, reach=1.6, bins=48):
    """Outer radius around a moving centre, by height and direction."""
    out = np.zeros((len(ys), bins))
    grid = np.linspace(-np.pi, np.pi, bins, endpoint=False)
    for i, y in enumerate(ys):
        q = points[abs(points[:, 1] - y) < reach][:, [0, 2]] - centre[i]
        if len(q) < 6:
            out[i] = np.nan; continue
        a, d = np.arctan2(q[:, 0], q[:, 1]), np.hypot(*q.T)
        o = np.argsort(a)
        out[i] = np.interp(grid, a[o], d[o], period=2 * np.pi)
    for j in range(bins):
        ok = ~np.isnan(out[:, j])
        out[:, j] = np.interp(ys, ys[ok], out[ok, j])
    return out


def look_up(table, ys, y, angle):
    b = table.shape[1]
    return ndimage.map_coordinates(np.c_[table, table[:, :1]], [
        np.interp(y, ys, np.arange(len(ys))), (angle + np.pi) / (2 * np.pi) * b], order=1, mode="nearest")


def push_out(p, points, centre, ys, gap, most=3.0, ease_in=0.0):
    """Moves cloth outward where the given surface would come through it."""
    c = np.c_[np.interp(p[:, 1], ys, centre[:, 0]), np.interp(p[:, 1], ys, centre[:, 1])]
    d = p[:, [0, 2]] - c
    rad, ang = np.hypot(*d.T), np.arctan2(d[:, 0], d[:, 1])
    more = np.clip(look_up(radius_table(points, centre, ys), ys, p[:, 1], ang) + gap - rad, 0, most)
    if ease_in:  # fades in from the lowest height instead of starting with a step
        more *= step((p[:, 1] - ys[0]) / ease_in)
    out = p.copy()
    out[:, [0, 2]] += d / np.maximum(rad, 1e-6)[:, None] * more[:, None]
    return out


def step(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


class PantsTemplate:
    """Picks which body triangles pants cover, once, on the neutral body. length: how much of the way from crotch to ankle they reach."""

    def __init__(self, body, neutral, state, length=1.0):
        self.faces_all = body.faces.numpy()
        J = lambda n: state[0, body.names.index(n), :3].numpy()
        names = np.array(body.names)[body.main_joint].astype(str)
        arm = np.array([any(k in n for k in ("uparm", "lowarm", "wrist", "thumb", "index", "middle", "ring", "pinky")) for n in names])
        self.crotch = body.crotch
        self.waist_y, ankle = J("l_upleg")[1] + 10.5, J("l_foot")[1]
        self.lean = 0.9 if length > .95 else 0.0  # full-length hems sit higher over the foot than at the heel
        ankle = neutral[body.crotch, 1] - length * (neutral[body.crotch, 1] - ankle)
        keep = (neutral[:, 1] < self.waist_y) & (neutral[:, 1] > ankle + 0.5) & ~arm
        faces = self.faces_all[keep[self.faces_all].all(1)]
        comp = trimesh.graph.connected_components(trimesh.graph.face_adjacency(faces), nodes=np.arange(len(faces)))
        faces = faces[max(comp, key=len)]
        self.used, inv = np.unique(faces, return_inverse=True)
        self.faces = inv.reshape(-1, 3)
        lower = (neutral[:, 1] < J("l_upleg")[1] + 24) & ~arm
        self.trunk = lower & (neutral[:, 1] > neutral[body.crotch, 1])
        self.leg = {k: lower & (neutral[:, 0] * k > 0) & (neutral[:, 1] < neutral[body.crotch, 1]) for k in (1, -1)}
        self.L = _smooth_matrix(self.faces, len(self.used))
        self.side = np.where(neutral[self.used, 0] >= 0, 1, -1)
        e = np.sort(np.concatenate([self.faces[:, [0, 1]], self.faces[:, [1, 2]], self.faces[:, [2, 0]]]), 1)
        e, n = np.unique(e, axis=0, return_counts=True)
        rim = np.unique(e[n == 1])
        y = neutral[self.used][rim, 1]
        self.waist, low = rim[y > self.waist_y - 8], rim[y < ankle + 8]
        self.hems = [low[self.side[low] == s] for s in (1, -1)]
        edge = np.zeros(len(neutral), bool)
        edge[self.used] = True
        self.inner = edge.copy()
        nb = _smooth_matrix(self.faces_all, len(neutral))
        for _ in range(3):
            self.inner &= np.asarray(nb @ self.inner.astype(float)).ravel() > 0.999

    def _level(self, p, rim, line, reach, up):
        """Flatten one opening to a level edge."""
        c = p[rim].mean(0)
        turn = lambda q: np.arctan2(q[:, 0] - c[0], q[:, 2] - c[2])
        o = np.argsort(turn(p[rim]))
        ring = p[rim][o]
        gap = np.interp(turn(p), turn(ring), line - ring[:, 1], period=2 * np.pi)
        near = (p[:, 1] - line) if up else (line - p[:, 1])
        w = np.clip(1 - near / reach, 0, 1)
        if up:
            w = w * (np.sign(p[:, 0]) == np.sign(c[0]))
        lean = self.lean * np.cos(turn(p)) if up else np.zeros(len(p))
        p[:, 1] += (gap + lean) * w
        p[rim, 1] = line + lean[rim]

    def build(self, v, legs, ease=0.9):
        """legs: leg width at each step from crotch to hem, as a share of the full hip width."""
        base = v[self.used]
        n = trimesh.Trimesh(base, self.faces, process=False).vertex_normals.copy()
        for _ in range(12):
            n = self.L @ n
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        p = base + n * ease
        for _ in range(25):  # bridges the seat instead of following every dip
            p = p + 0.55 * (self.L @ p - p)
            p += n * np.maximum(0.55 - ((p - base) * n).sum(1), 0)[:, None]
        self.crotch_y = v[self.crotch, 1] - 0.8
        self.hem_y = np.mean([base[h, 1].mean() for h in self.hems]) - 0.5
        self.top_y = np.percentile(base[self.waist, 1], 60)
        hip = p[(p[:, 1] > self.crotch_y + 4) & (p[:, 1] < self.crotch_y + 14)]
        ring = hip[abs(hip[:, 1] - np.median(hip[:, 1])) < 2.5][:, [0, 2]]
        around = ConvexHull(ring).area  # in 2D, "area" is the length of the outline
        ys = np.linspace(self.hem_y, self.crotch_y, 60)
        self.axis = {}
        grown = p.copy()
        for s in (1, -1):
            mine = self.side == s
            mid = []
            for y in ys:
                m = mine & (abs(base[:, 1] - y) < 2.0)
                q = base[m][:, [0, 2]]
                mid.append((q.max(0) + q.min(0)) / 2 if len(q) > 3 else [np.nan] * 2)
            mid = np.array(mid)
            for k in (0, 1):
                ok = ~np.isnan(mid[:, k])
                mid[:, k] = ndimage.gaussian_filter1d(np.interp(ys, ys[ok], mid[ok, k]), 4)
            self.axis[s] = mid
            y = p[mine, 1]
            c = np.c_[np.interp(y, ys, mid[:, 0]), np.interp(y, ys, mid[:, 1])]
            d = p[mine][:, [0, 2]] - c
            rad, ang = np.hypot(*d.T), np.arctan2(d[:, 0], d[:, 1])
            # The cloth's length around the leg comes from the photo. Where the leg is already wider, it stays on the skin.
            size = []
            for y0 in ys:
                t = (self.crotch_y - y0) / (self.crotch_y - self.hem_y)
                want = ROOM * around * np.interp(t, np.linspace(0, 1, len(legs)), legs) / (2 * np.pi)
                m = abs(y - y0) < 2.0
                if m.sum() < 6:
                    size.append(want); continue
                o = np.argsort(ang[m])
                r = np.interp(np.linspace(-np.pi, np.pi, 48, endpoint=False), ang[m][o], rad[m][o], period=2 * np.pi)
                lo, hi = 0.0, want * 1.3
                for _ in range(18):
                    k = (lo + hi) / 2
                    lo, hi = (k, hi) if np.maximum(r, k).mean() < want else (lo, k)
                size.append(lo)
            size = ndimage.gaussian_filter1d(np.array(size), 1.2)
            R = np.interp(y, ys, size)
            w = step((self.crotch_y + 9 - y) / 14)
            new = rad + np.maximum(R - rad, 0) * w
            out = c + d / np.maximum(rad, 1e-6)[:, None] * new[:, None]
            # Legs meet in the middle but never cross.
            inside = s * out[:, 0]
            limit = 0.25 * step((self.crotch_y - y) / 3)
            out[:, 0] = np.where(y < self.crotch_y, s * np.maximum(inside, limit), out[:, 0])
            grown[mine, 0], grown[mine, 2] = out[:, 0], out[:, 1]
        p = grown
        hold = np.concatenate([self.waist, *self.hems])
        for _ in range(4):
            q = p + 0.4 * (self.L @ p - p)
            q[hold] = p[hold]
            p = q
        for h in self.hems:
            self._level(p, h, self.hem_y, 10, True)
        self._level(p, self.waist, self.top_y, 7, False)
        return self._clear(p, v)

    def _clear(self, p, v):
        """Nothing underneath may show through: hips and belly first, then each lower leg and foot."""
        up = np.linspace(self.crotch_y + 2, self.top_y + 1, 24)
        torso = v[self.trunk]
        self.middle = np.array([[0, (q.max() + q.min()) / 2] for y in up for q in [torso[abs(torso[:, 1] - y) < 1.6][:, 2]]])
        self.up = up
        high = p[:, 1] > self.crotch_y + 2
        p[high] = push_out(p[high], torso, self.middle, up, 0.6, ease_in=7)
        ys = np.linspace(self.hem_y - 1, self.crotch_y - 6, 50)
        for s in (1, -1):
            c = np.c_[[np.interp(ys, np.linspace(self.hem_y, self.crotch_y, 60), self.axis[s][:, k]) for k in (0, 1)]].T
            low = (self.side == s) & (p[:, 1] < self.crotch_y - 6)
            p[low] = push_out(p[low], v[self.leg[s]], c, ys, 0.35, 2.0)
        for h in self.hems:
            q = p[h] - p[h].mean(0)
            o = h[np.argsort(np.arctan2(q[:, 0], q[:, 2]))]
            p[o] = ndimage.gaussian_filter1d(p[o], 1.5, axis=0, mode="wrap")
        return p

    def flat(self, p):
        """Where each point sits on the pants laid flat: down (0 waist, 1 crotch, 2 hem), across (0 middle or inseam, 1 side), front."""
        y = p[:, 1]
        down = np.where(y >= self.crotch_y, (self.top_y - y) / (self.top_y - self.crotch_y),
                        1 + (self.crotch_y - y) / (self.crotch_y - self.hem_y))
        rows = np.linspace(self.hem_y, self.top_y, 90)
        across, ahead = np.zeros(len(p)), np.zeros(len(p))
        for s in (1, -1):
            m = self.side == s
            x, z = s * p[m, 0], p[m, 2]
            tab = []
            for r in rows:
                near = abs(y[m] - r) < 1.8
                a, b = x[near], z[near]
                inn = 0.0 if r > self.crotch_y else a.min()
                out = a.max()
                zo = b[a > out - 0.12 * (out - inn)].mean()
                zi = b[a < inn + 0.12 * (out - inn)].mean() if r < self.crotch_y - 2 else zo
                tab.append((inn, out, zi, zo))
            tab = ndimage.gaussian_filter1d(np.array(tab), 1.0, axis=0)
            inn, out, zi, zo = (np.interp(y[m], rows, tab[:, k]) for k in range(4))
            f = np.clip((x - inn) / (out - inn), 0, 1)
            hip = np.arcsin(f) / np.pi + f / 2  # between a flat-lay and a front view, so pressed creases run straight
            leg = 0.5 + np.arcsin(2 * f - 1) / np.pi
            w = step((self.crotch_y + 8 - y[m]) / 14)
            across[m] = hip * (1 - w) + leg * w
            ahead[m] = z - (zi * (1 - f) + zo * f)
        return down, across, ahead


def widths(cut, ratio=1.0):
    """Leg width from crotch to hem, as a share of the hip width."""
    top, crotch, low = cut.rows
    e = cut.edges
    full = np.percentile((e[:, 3] - e[:, 0])[top + int(.5 * (crotch - top)):crotch + 1], 80)
    i = np.arange(len(e))
    leg = [np.interp(np.linspace(crotch, end - .015 * (low - top), STEPS), i, e[:, b] - e[:, a])
           for (a, b), end in zip(((0, 1), (2, 3)), cut.ends)]
    # The narrower leg, because one turned towards the camera looks wider.
    return ndimage.gaussian_filter1d(np.minimum(*leg) * .7 + np.maximum(*leg) * .3, 4) / full


def panel(photo, cut):
    """The photo straightened: rows run waist, crotch (at RISE), hem. Left half is one leg, right half the other."""
    rgb = np.asarray(photo.convert("RGB")).astype(np.float32)
    top, crotch, low = cut.rows
    wide = np.median(cut.edges[:, 3] - cut.edges[:, 0])
    mask = cut.mask.copy()
    hips = slice(top, crotch)
    # Closing also eats into the edge of the slice, so what was already there is kept.
    mask[hips] |= ndimage.binary_fill_holes(ndimage.binary_closing(mask[hips], iterations=12))
    core = ndimage.binary_erosion(mask, iterations=max(3, int(wide * .022)))
    cloth = np.median(rgb[core], 0)
    _, idx = ndimage.distance_transform_edt(~core, return_indices=True)
    filled = rgb[idx[0], idx[1]]
    i = np.arange(len(rgb))
    r = np.linspace(0, 1, TEX)
    y = np.stack([np.where(r < RISE, top + r / RISE * (crotch - top), crotch + (r - RISE) / (1 - RISE) * (end - crotch))
                  for end in cut.ends])  # one per leg
    u = np.linspace(0, 1, TEX // 2)
    e = [np.interp(y[k // 2], i, ndimage.gaussian_filter1d(cut.edges[:, k], 2))[:, None] for k in range(4)]
    # A little inside each edge: the last few pixels are shadow or background.
    below = np.clip((r - RISE) / .04, 0, 1)[:, None]
    rim = [.035 * (e[1] - e[0]), .035 * (e[3] - e[2])]
    e = [e[0] + rim[0], e[1] - rim[0] * below, e[2] + rim[1] * below, e[3] - rim[1]]
    xx = np.concatenate([e[0] + (e[1] - e[0]) * u, e[2] + (e[3] - e[2]) * u], 1)
    yy = np.repeat(y.T, TEX // 2, 1)
    out = np.stack([ndimage.map_coordinates(filled[..., k], [yy, xx], order=1, mode="nearest") for k in range(3)], -1)
    out = out.clip(0, 255).astype(np.uint8)
    return (_close_fly(_even(out, cloth), cloth) if _plain(out, cloth) else out), cloth


def _close_fly(front, cloth):
    """Pants are often photographed with the fly folded open. If one side shows its lining, use the other side for both."""
    a = np.asarray(Image.fromarray(front).resize((128, 128), Image.BOX)).astype(float)
    rows = slice(5, int(RISE * 128 * .6))
    tone = np.median(a[44:110].reshape(-1, 3), 0)
    far = [(np.linalg.norm(h - tone, axis=2) > 45).mean() for h in (a[rows, 18:62], a[rows, 66:110])]
    if max(far) < .15 or max(far) < 4 * min(far):
        return front
    f, half = front.astype(np.float32), TEX // 2
    twin = f[:, ::-1]
    r = np.arange(TEX)[:, None, None] / (RISE * TEX)
    use = 1 - step((r - .8) / .3)
    side = slice(half, TEX) if far[1] > far[0] else slice(0, half)
    f[:, side] = f[:, side] * (1 - use) + twin[:, side] * use
    return f.clip(0, 255).astype(np.uint8)


def _even(front, cloth):
    """Takes out most of the photo's own shadows on plain cloth, since the 3D view adds its own. Folds and stitching stay."""
    f = front.astype(np.float32)
    half, blur = TEX // 2, (45, 28, 0)
    legs = np.concatenate([ndimage.gaussian_filter(f[:, a:a + half], blur, mode="nearest") for a in (0, half)], 1)
    down = np.clip((np.arange(TEX) - RISE * TEX) / 60, 0, 1)[:, None, None]
    soft = ndimage.gaussian_filter(f, blur, mode="nearest") * (1 - down) + legs * down
    # Each color on its own, because shadows on bright cloth are also more colorful.
    usual = np.median(soft.reshape(-1, 3), 0)
    return (f * ((usual + 4) / (soft + 4)) ** .85).clip(0, 255).astype(np.uint8)


RISE = 0.34


def _plain(front, cloth):
    """Is it one colour (True), or does it have a pattern that should carry on around the back?"""
    a = np.asarray(Image.fromarray(front).resize((64, 64), Image.BOX)).astype(float)[24:60]
    shade = a @ cloth / (cloth @ cloth)
    hue = np.median(np.linalg.norm(a - shade[..., None] * cloth, axis=2))
    other = (np.abs(a - np.median(a.reshape(-1, 3), 0)).max(2) > 30).mean()  # plain cloth in uneven light stays under .3
    return hue < 14 and other < .4


def back_of(front, cloth):
    """No photo of the back: legs repeat the front, so both seams match. The seat is plain cloth without the fly or drawstring."""
    if not _plain(front, cloth):
        return front.copy()
    f = front.astype(np.float32)
    rise, size = int(RISE * TEX), 160
    best, spot = 1e9, None
    for y in range(rise, TEX - size - 80, 32):
        for x in range(40, TEX - size - 40, 32):
            if x < TEX // 2 < x + size:
                continue
            c = f[y:y + size, x:x + size].mean(2)
            d = c.std()
            if d < best:
                best, spot = d, (y, x)
    y, x = spot
    piece = f[y:y + size, x:x + size]
    grain = piece - ndimage.gaussian_filter(piece, (12, 12, 0))
    grain = np.concatenate([grain, grain[::-1]]); grain = np.concatenate([grain, grain[:, ::-1]], 1)
    grain = np.tile(grain, (TEX // (2 * size) + 1, TEX // (2 * size) + 1, 1))[:TEX, :TEX]
    # The seat's colour: the upper legs, very softly shaded.
    tone = np.median(f[rise:rise + 260].reshape(-1, 3), 0)
    seat = tone + grain
    band = np.median(np.concatenate([f[:, 60:200], f[:, -200:-60]], 1), 1)[:, None]
    r = np.arange(TEX)[:, None, None]
    belt = 1 - step((r - .14 * rise) / (.03 * rise))
    seat = seat * (1 - belt) + (band + grain * .5) * belt
    w = step((r - .8 * rise) / (.65 * rise))
    return (seat * (1 - w) + f * w).clip(0, 255).astype(np.uint8)


def textured(template, p, front, back):
    """front, back: panels as seen from the front (the back is not mirrored)."""
    down, across, ahead = template.flat(p)
    f, s = template.faces, template.side
    is_front = ahead[f].mean(1) > 0
    key = f + len(p) * np.where(is_front, 0, 1)[:, None]
    used, inv = np.unique(key, return_inverse=True)
    src, on_back = used % len(p), used // len(p)
    row = np.where(down[src] < 1, down[src] * RISE, RISE + (down[src] - 1) * (1 - RISE))
    # Triangles across a side seam or inseam run off the edge of their panel, so side stripes stay straight.
    a, past = across[src], (ahead[src] > 0) == (on_back == 1)
    a = np.where(past & (a > .5), 2 - a, a)
    a = np.where(past & (a <= .5) & (down[src] > 1), 0, a)
    x = np.clip(.5 + .5 * s[src] * a, .004, .996)
    atlas = Image.fromarray(np.concatenate([front, back], 1))
    normals = trimesh.Trimesh(p, f, process=False).vertex_normals[src]
    mat = PBRMaterial(baseColorTexture=atlas, metallicFactor=0.0, roughnessFactor=0.95, doubleSided=True, name="cloth")
    return trimesh.Trimesh(p[src], inv.reshape(-1, 3), vertex_normals=normals, process=False,
                           visual=TextureVisuals(uv=np.c_[x / 2 + on_back / 2, 1 - np.clip(row, .002, .998)], material=mat))
