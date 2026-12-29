"""Jackets for any fitted body, worn closed or open: length, sleeves, collar and front opening come from the photo."""
import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage, sparse
from scipy.spatial import ConvexHull
from trimesh.visual.material import PBRMaterial
from trimesh.visual.texture import TextureVisuals
from outfit import shirt_over
from pants import _plain, look_up, step
from shirt import _smooth_matrix

TALL = 1024
FRONT, SLEEVE, LINING = 704, 304, 32  # columns: front, back, two sleeves, lining
WIDE = 2 * FRONT + 2 * SLEEVE + LINING
ROWS = {"collar": 0.0, "shoulder": .12, "armpit": .34, "hem": 1.0}  # where each part of the photo lands in a panel
BINS = 72
PRINTED = .09  # share of another color on both sides that makes it an all-over print
LOWEST_LIGHT = .3  # how dark a fold or a quilted seam gets, compared with the cloth itself
AROUND = 36  # directions in the table that the app gets
GRID = np.linspace(-np.pi, np.pi, BINS, endpoint=False)


# ---------- photo -> flat artwork and proportions ----------

def _sample(rgb, xx, yy):
    return np.stack([ndimage.map_coordinates(rgb[..., k], [yy, xx], order=1, mode="nearest") for k in range(3)], -1)


def read(photo, cut, side="front"):
    """Returns the front panel, the sleeve panels, the cloth's colour, and the shape notes that reshaping needs later."""
    rgb = np.asarray(photo.convert("RGB")).astype(np.float32)
    H, W = rgb.shape[:2]
    n = len(cut.mask)
    if side == "back":
        cut.mask = cut.whole
    mask = np.asarray(Image.fromarray(cut.mask.astype(np.float32)).resize((W, H), Image.BICUBIC)) > .5
    row, col = H / n, W / n
    wide = np.median((cut.seam[:, 1] - cut.seam[:, 0])[cut.rows["armpit"]:cut.rows["hem"]]) * col
    core = ndimage.binary_erosion(mask, iterations=max(3, int(wide * .018)))
    cloth = np.median(rgb[core], 0)
    _, idx = ndimage.distance_transform_edt(~core, return_indices=True)
    rgb = rgb[idx[0], idx[1]]
    i = np.arange(n)
    r = np.linspace(0, 1, TALL)
    # One centimetre in the photo, going by the sleeves: they end at the wrist on nearly every jacket.
    sh = cut.rows["shoulder"]
    sleeve = np.mean([np.hypot((cut.outer[c, k] - cut.outer[sh, k]) * col, (c - sh) * row) for k, c in enumerate(cut.cuff)])
    high = min(sh - cut.rows["collar"], .2 * sleeve / row)  # a hood is cut down to a high collar
    marks = [sh - high, sh, cut.rows["armpit"], cut.rows["hem"]]
    y = np.interp(r, list(ROWS.values()), marks)
    at = lambda a, sm=2.0: np.interp(y, i, ndimage.gaussian_filter1d(a, sm))
    if side == "back":  # no opening on this side
        cut.worn_open = False
        cut.inner = np.repeat(cut.seam.mean(1, keepdims=True), 2, 1)
        cut.middle = ndimage.gaussian_filter1d(cut.inner[:, 0], 8)
    left, right = np.maximum(at(cut.seam[:, 0]), at(cut.outer[:, 0])), np.minimum(at(cut.seam[:, 1]), at(cut.outer[:, 1]))
    a, b = at(cut.inner[:, 0], 1.0), at(cut.inner[:, 1], 1.0)
    mid = (a + b) / 2 if cut.worn_open else at(cut.middle)
    mid = np.clip(mid, left + .2 * (right - left), right - .2 * (right - left))
    crew = (.34 * step((.2 - r) / .1))[:, None]  # an ordinary neckline, where the photo can't tell
    if cut.worn_open:  # each half reaches from the sleeve to its own front edge
        gap = crew.repeat(2, 1)
        lm, rm = np.minimum(a, mid), np.maximum(b, mid)
    else:
        gap = np.stack([(mid - a) / (mid - left), (b - mid) / (right - mid)], 1).clip(0, .8)
        gap[gap < .05] = 0
        gap = gap.mean(1)
        # The neckline only narrows on its way down, and rounded fronts only on their way up. Anything else, such as a price tag, is not an opening.
        top, half = int(.1 * TALL), int(.6 * TALL)
        neck, tail = gap.copy(), np.minimum.accumulate(gap[::-1])[::-1]
        neck[top:] = np.minimum.accumulate(gap[top:])
        tail[:half] = 0
        gap = ndimage.gaussian_filter1d(np.maximum(neck, tail), 7)[:, None].repeat(2, 1)
        gap[gap < .035] = 0
        lm = rm = mid
    if side == "back":
        gap = crew.repeat(2, 1)
    u = np.linspace(0, 1, FRONT // 2)[None]
    rim = .02
    lx = (left[:, None] * (1 - u) + lm[:, None] * u) + rim * (lm - left)[:, None] * (1 - u)
    rx = (rm[:, None] * (1 - u) + right[:, None] * u) - rim * (right - rm)[:, None] * u
    xx = np.concatenate([lx, rx], 1) * col
    front = _sample(rgb, xx, np.repeat((y * row)[:, None], FRONT, 1)).clip(0, 255).astype(np.uint8)
    arms = []
    for k in (0, 1):
        ys = np.linspace(sh, cut.cuff[k] - .012 * n, TALL)
        o, s = (np.interp(ys, i, ndimage.gaussian_filter1d(z[:, k], 2)) for z in (cut.outer, cut.seam))
        # The armhole is wide at the top of the sleeve in 3D, so the shoulder keeps some width here too.
        least = .1 * wide / col
        s = np.where(abs(s - o) < least, o + (least if k == 0 else -least), s)
        v = np.linspace(.06, .94, SLEEVE)[None]
        arms.append(_sample(rgb, (o[:, None] * (1 - v) + s[:, None] * v) * col, np.repeat((ys * row)[:, None], SLEEVE, 1)).clip(0, 255).astype(np.uint8))
    body = ((right - left) * col)[r > ROWS["armpit"]]
    chest = np.median(body[:len(body) // 8])
    shape = ndimage.gaussian_filter1d(body / chest, 60, mode="nearest")[np.linspace(0, len(body) - 1, 24).astype(int)]
    lengths = [np.interp(np.linspace(cut.rows["armpit"], cut.cuff[k], 16), i, abs(cut.seam[:, k] - cut.outer[:, k])) * col for k in (0, 1)]
    notes = dict(length=(cut.rows["hem"] - sh) * row / sleeve, collar=high * row / sleeve, body=shape.clip(.8, 1.45),
                 sleeve=ndimage.gaussian_filter1d(np.mean(lengths, 0), 1.5) / sleeve, gap=gap.mean(1)[np.linspace(0, TALL - 1, 128).astype(int)])
    if side == "back":  # both sides are drawn as seen from the front
        front, arms = front[:, ::-1], arms[::-1]
    return front, arms, cloth.astype(np.uint8), notes


def other_color(a, cloth):
    """Which pixels are really another color, and not the same cloth in light or shadow."""
    tint = lambda c: np.stack([c[..., 0] - c[..., 1], (c[..., 0] + c[..., 1]) / 2 - c[..., 2]], -1)
    t, own = tint(a), tint(cloth)
    strong, base = np.linalg.norm(t, axis=-1), np.linalg.norm(own)
    if base < 15:  # gray, black or white cloth
        return strong > 38
    turned = (t @ own) / np.maximum(strong * base, 1e-6) < np.cos(np.radians(40))
    return turned & (strong > 15)


def back_of(front, cloth, prints=True):
    """No photo of the back: each row carries on the colour at the side seams, so bands and blocks continue but prints and pockets do not."""
    f = front.astype(np.float32)
    lo, hi = int(.05 * FRONT), int(.13 * FRONT)
    left, right = np.median(f[:, lo:hi], 1), np.median(f[:, -hi:-lo], 1)
    left, right = (ndimage.median_filter(s, (25, 1)) for s in (left, right))
    base = cloth.astype(np.float32)
    # A print that reaches both sides goes all the way round.
    low = ndimage.gaussian_filter(f, (4, 4, 0))[int(.4 * TALL):int(.88 * TALL):8, ::8]
    other = other_color(low, base)
    if prints and min(other[:, 8:32].mean(), other[:, -32:-8].mean()) > PRINTED:
        half = f[:, :FRONT // 2 - 24]
        half = np.asarray(Image.fromarray(half.astype(np.uint8)).resize((FRONT // 2, TALL))).astype(np.float32)
        return np.concatenate([half, half[:, ::-1]], 1).astype(np.uint8)
    both = (left + right) / 2
    differs = np.linalg.norm(both - base, axis=1)
    # Half of a jacket is often in shadow. The back takes the lighter of the two tones.
    edge = np.median(both[int(.45 * TALL):int(.85 * TALL)], 0)
    if np.linalg.norm(edge - base) < 60 and edge.sum() > base.sum():
        base = edge
    differs = np.linalg.norm(both - base, axis=1)
    # The same cloth in more or less light is not a pattern.
    shade = np.clip(both @ base / max(base @ base, 1), LOWEST_LIGHT, 1.35)
    differs[np.linalg.norm(both - shade[:, None] * base, axis=1) < 26] = 0
    # Narrow, nearly black rows between chest and hem are the seams of a quilted jacket.
    dark = both.sum(1) < LOWEST_LIGHT * base.sum()
    dark &= ~ndimage.binary_opening(dark, np.ones(int(.12 * TALL)))
    dark[int(.88 * TALL):] = False
    differs[ndimage.binary_dilation(dark, iterations=8)] = 0
    agree = np.linalg.norm(left - right, axis=1) < 60
    keep = np.clip((differs - 22) / 20, 0, 1) * agree
    keep[int(.1 * TALL):int(.42 * TALL)] = 0  # chest details and sleeves would turn into stripes across the shoulders
    if _plain(front, cloth):  # on plain cloth, only a ribbed hem or a different collar is real; the rest is light and seams
        r = np.linspace(0, 1, TALL)
        keep *= np.maximum(r < .1, r > .88) * np.clip((differs - 40) / 20, 0, 1)
    keep = ndimage.gaussian_filter1d(keep, 2)[:, None]
    rows = (left + right) / 2 * keep + base * (1 - keep)
    # A little of the cloth's own grain, from the calmest patch of the front.
    size, best, spot = 120, 1e9, (500, 60)
    for y in range(int(.4 * TALL), int(.9 * TALL) - size, 30):
        for x in (40, 90, 140, FRONT // 2 + 60, FRONT // 2 + 110, FRONT // 2 + 160):
            d = f[y:y + size, x:x + size].mean(2).std()
            if d < best:
                best, spot = d, (y, x)
    piece = f[spot[0]:spot[0] + size, spot[1]:spot[1] + size]
    grain = piece - ndimage.gaussian_filter(piece, (6, 6, 0))
    grain = grain.clip(*np.percentile(grain, [6, 94]))
    grain = np.concatenate([grain, grain[::-1]]); grain = np.concatenate([grain, grain[:, ::-1]], 1)
    grain = np.tile(grain, (TALL // (2 * size) + 1, FRONT // (2 * size) + 1, 1))[:TALL, :FRONT]
    return (rows[:, None] + grain).clip(0, 255).astype(np.uint8)


def front_of(back, cloth):
    """Only a photo of the back: a plain front with a line where it closes."""
    f = back_of(back, cloth, prints=False).astype(np.float32)
    f[:, FRONT // 2 - 3:FRONT // 2 + 3] *= .72
    return f.astype(np.uint8)


def atlas(front, arms, back, cloth):
    lining = np.tile((cloth * .5 + 12).astype(np.uint8), (TALL, LINING, 1))
    return Image.fromarray(np.concatenate([front, back, *arms, lining], 1))


# ---------- cutting meshes along a line ----------

def split(faces, field):
    """Keeps the part of a mesh where field > 0. Returns the new faces and a matrix that turns old vertex values into new ones."""
    field = np.where(abs(field) < 1e-6, 1e-6, field)
    pos = field > 0
    count = pos[faces].sum(1)
    whole, one, two = faces[count == 3], faces[count == 1], faces[count == 2]
    turn = lambda f, lead: np.stack([f[np.arange(len(f)), (lead + k) % 3] for k in range(3)], 1)
    one, two = turn(one, pos[one].argmax(1)), turn(two, (~pos[two]).argmax(1))
    edges = np.concatenate([one[:, [0, 1]], one[:, [0, 2]], two[:, [0, 1]], two[:, [0, 2]]])
    key, inv = np.unique(np.sort(edges, 1), axis=0, return_inverse=True)
    inv, n = inv.ravel() + len(field), len(field)
    a, b, c, d = np.split(inv, np.cumsum([len(one), len(one), len(two)]))
    out = np.concatenate([whole, np.c_[one[:, 0], a, b], np.c_[c, two[:, 1], two[:, 2]], np.c_[c, two[:, 2], d]])
    t = field[key[:, 0]] / (field[key[:, 0]] - field[key[:, 1]]) if len(key) else np.zeros(0)
    k = np.arange(len(key)) + n
    M = sparse.csr_matrix((np.r_[np.ones(n), 1 - t, t], (np.r_[np.arange(n), k, k], np.r_[np.arange(n), key[:, 0], key[:, 1]])), shape=(n + len(key), n))
    used, inv = np.unique(out, return_inverse=True)
    return inv.reshape(-1, 3), M[used]


def rims(faces):
    """The open edges of a mesh, as ordered loops."""
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    s, inv, n = np.unique(np.sort(e, 1), axis=0, return_inverse=True, return_counts=True)
    after = {a: b for a, b in e[n[inv.ravel()] == 1]}
    loops = []
    while after:
        start = next(iter(after)); loop = [start]; at = after.pop(start)
        while at != start and at in after:
            loop.append(at); at = after.pop(at)
        loops.append(np.array(loop))
    return sorted(loops, key=len, reverse=True)


def _hull(q, centre, pad=0.0):
    """Radius of a band pulled tight around points, by direction."""
    if len(q) < 4:
        return np.full(BINS, np.nan)
    h = q[ConvexHull(q).vertices] - centre
    h = np.r_[h, h[:1]]
    line = np.concatenate([h[k] + np.linspace(0, 1, 24, endpoint=False)[:, None] * (h[k + 1] - h[k]) for k in range(len(h) - 1)])
    a = np.arctan2(line[:, 0], line[:, 1]); o = np.argsort(a)
    return np.interp(GRID, a[o], np.hypot(*line.T)[o], period=2 * np.pi) + pad


# ---------- the 3D shape ----------

class JacketTemplate:
    """Picks which body triangles a jacket covers, once, on the neutral body. A collar and a skirt are added to its edges."""
    DOWN, UP = 46, 5  # added rows below the hips and above the neck

    def __init__(self, body, neutral, state):
        self.faces_all = body.faces.numpy()
        J = lambda n: state[0, body.names.index(n), :3].numpy()
        names = np.array(body.names)[body.main_joint].astype(str)
        self.joints = [[body.names.index(s + j) for j in ("uparm", "lowarm", "wrist")] for s in ("l_", "r_")]
        self.arm = np.array([any(k in n for k in ("uparm", "lowarm", "wrist", "thumb", "index", "middle", "ring", "pinky")) for n in names])
        self.crotch = body.crotch
        neck = J("c_neck")[1]
        reach = np.zeros(len(neutral))
        for k, (a, b, c) in enumerate(self.joints):
            on = self.arm & (neutral[:, 0] * (1 - 2 * k) > 0)
            reach[on] = self._along(neutral[on], *(state[0, j, :3].numpy() for j in (a, b, c)))[0]
        head = np.array([any(k in n for k in ("head", "jaw", "eye", "teeth", "tongue")) for n in names])
        keep = (neutral[:, 1] > J("l_upleg")[1] - 4) & (neutral[:, 1] < neck + 5.5) & (reach < 1.0) & ~(head & (neutral[:, 1] > neck + 5.5))
        faces = self.faces_all[keep[self.faces_all].all(1)]
        comp = trimesh.graph.connected_components(trimesh.graph.face_adjacency(faces), nodes=np.arange(len(faces)))
        faces = faces[max(comp, key=len)]
        self.used, inv = np.unique(faces, return_inverse=True)
        faces = inv.reshape(-1, 3)
        n = len(self.used)
        self.L = _smooth_matrix(faces, n)
        loops = rims(faces)
        y = np.array([neutral[self.used][l, 1].mean() for l in loops])
        x = np.array([abs(neutral[self.used][l, 0].mean()) for l in loops])
        middle = [l for l, k in zip(loops, x) if k < 5]
        self.low = min(middle, key=lambda l: neutral[self.used][l, 1].mean())
        self.top = max(middle, key=lambda l: neutral[self.used][l, 1].mean())
        self.n, self.shell = n, faces
        rows = []
        for ring, count in ((self.low, self.DOWN), (self.top, self.UP)):
            m, last = len(ring), ring
            for _ in range(count):
                new = np.arange(m) + n + sum(len(r) for r in rows)
                rows.append(new)
                a, b, c, d = last, np.roll(last, -1), new, np.roll(new, -1)
                faces = np.concatenate([faces, np.c_[b, a, c], np.c_[b, c, d]])
                last = new
        self.rows_down, self.rows_up = rows[:self.DOWN], rows[self.DOWN:]
        self.faces, self.size = faces, n + sum(len(r) for r in rows)
        # The armhole: a soft edge around everything that belongs to the arm.
        is_arm = np.zeros(self.size)
        is_arm[:n] = np.clip(reach[self.used] / .05, 0, 1)
        smooth = _smooth_matrix(faces, self.size)
        for _ in range(5):
            is_arm = smooth @ is_arm
        self.is_arm = is_arm
        self.reach = reach

    @staticmethod
    def _along(p, a, b, c):
        """How far along the arm (0 shoulder, 1 wrist), and the vector away from its middle."""
        l1, l2 = np.linalg.norm(b - a), np.linalg.norm(c - b)
        u1, u2 = (b - a) / l1, (c - b) / l2
        s1, s2 = (p - a) @ u1, np.maximum((p - b) @ u2, 0)
        d1, d2 = p - a - np.minimum(s1, l1)[:, None] * u1, p - b - s2[:, None] * u2
        first = np.linalg.norm(d1, axis=1) < np.linalg.norm(d2, axis=1)
        t = np.where(first, np.minimum(s1, l1), l1 + s2) / (l1 + l2)
        return t, np.where(first[:, None], p - a - s1[:, None] * u1, d2)

    def build(self, v, joints, notes, shirts, shirt_used, legs):
        """v: the body. joints: its joint positions. shirts: T-shirt shapes that may be worn under it. legs: pants that may be."""
        base = v[self.used]
        n = trimesh.Trimesh(base, self.shell, process=False).vertex_normals.copy()
        for _ in range(10):
            n = self.L @ n
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        # The least distance from the skin: outside every shirt that may be under it.
        least = np.full(len(v), .5)
        for s in shirts:
            least[shirt_used] = np.maximum(least[shirt_used], np.clip(np.linalg.norm(s - v[shirt_used], axis=1), 0, 4))
        least = least[self.used] + .7
        for _ in range(6):
            least = np.maximum(least, self.L @ least)
        p = base + n * (least + .5)[:, None]
        for _ in range(16):
            p = p + .55 * (self.L @ p - p)
            p += n * np.maximum(least - ((p - base) * n).sum(1), 0)[:, None]
        arm = self.is_arm[:self.n]
        ring = (arm > .25) & (arm < .75)
        self.shoulder_y, self.armpit_y = p[ring, 1].max(), np.percentile(p[ring, 1], 3)
        long = np.mean([np.linalg.norm(joints[b] - joints[a]) + np.linalg.norm(joints[c] - joints[b]) for a, b, c in self.joints]) + 5
        self.hem_y = max(self.shoulder_y - np.clip(notes["length"], .55, 2.2) * long, 9)
        p = self._trunk(p, v, notes, shirts, legs, arm)
        p = self._sleeves(p, v, joints, notes, long, arm)
        return self._extend(p, v, notes, long)

    def _trunk(self, p, v, notes, shirts, legs, arm):
        """Below the armpits the jacket is a tube: tight around what is under it at least, and as wide as the photo says."""
        ys = np.linspace(min(self.hem_y - 6, v[self.crotch, 1] - 8), self.armpit_y + 2, 60)
        skin = v[~self.arm]
        under = np.concatenate([skin[skin[:, 1] < self.armpit_y + 6], *[s[s[:, 1] < self.armpit_y + 6] for s in shirts], legs])
        under = under[abs(under[:, 0]) < abs(p[(arm > .25) & (arm < .75), 0]).max() + 4]
        chest = under[abs(under[:, 1] - self.armpit_y + 3) < 2.5]
        self.ys = ys
        mid = np.array([(q.max() + q.min()) / 2 if len(q) > 3 else np.nan for y in ys for q in [under[abs(under[:, 1] - y) < 2][:, 2]]])
        mid = np.interp(ys, ys[~np.isnan(mid)], mid[~np.isnan(mid)])
        knee = v[self.crotch, 1] - 10  # under this, a coat hangs from the hips instead of following the shins
        mid = ndimage.gaussian_filter1d(np.where(ys < knee, np.interp(knee, ys, mid), mid), 4)
        self.mid = mid
        tight = np.array([_hull(under[abs(under[:, 1] - y) < 2][:, [0, 2]], [0, m], 1.1) for y, m in zip(ys, mid)])
        for j in range(BINS):
            ok = ~np.isnan(tight[:, j]); tight[:, j] = np.interp(ys, ys[ok], tight[ok, j])
        full = _hull(chest[:, [0, 2]], [0, np.interp(self.armpit_y - 3, ys, mid)], 1.6)
        down = np.clip((self.armpit_y - ys) / (self.armpit_y - self.hem_y), 0, 1)
        k = np.interp(down, np.linspace(0, 1, len(notes["body"])), notes["body"])
        want = np.maximum(tight, full[None] * k[:, None])
        # Cloth can only hang down from what is above it, not cling again under the seat.
        soft = ndimage.gaussian_filter(want, (3, 2), mode=("nearest", "wrap"))
        self.table = np.maximum(soft, tight)
        c = np.c_[np.zeros(len(p)), np.interp(p[:, 1], ys, mid)]
        d = p[:, [0, 2]] - c
        ang, rad = np.arctan2(d[:, 0], d[:, 1]), np.hypot(*d.T)
        w = step((self.armpit_y + 7 - p[:, 1]) / 8) * (1 - step(arm / .5))
        new = look_up(self.table, ys, p[:, 1], ang)
        out = p.copy()
        out[:, [0, 2]] = c + d / np.maximum(rad, 1e-6)[:, None] * (rad * (1 - w) + new * w)[:, None]
        return out

    def _sleeves(self, p, v, joints, notes, long, arm):
        """Sleeve width comes from the photo, but never less than the arm and a T-shirt sleeve need."""
        out = p.copy()
        size = np.asarray(notes["sleeve"]) * long / 2.7
        self.arms = []
        for k, js in enumerate(self.joints):
            a, b, c = (joints[j] for j in js)
            self.arms.append([a, b, c])
            mine = (arm > .02) & (p[:, 0] * (1 - 2 * k) > 0)
            t, away = self._along(p[mine], a, b, c)
            r = np.linalg.norm(away, axis=1)
            want = np.interp(np.clip((t - .25) / .75, 0, 1), np.linspace(0, 1, len(size)), size)
            want = np.minimum(want, 1.9 * np.maximum(r, 3.2))
            w = step((t - .08) / .25)
            grow = np.maximum(want - r, 0) * w
            out[mine] = p[mine] + away / np.maximum(r, 1e-6)[:, None] * grow[:, None]
        hold = np.concatenate([self.low, self.top])
        move = arm > .02
        for _ in range(5):
            q = out + .5 * (self.L @ out - out)
            q[hold] = out[hold]
            out = np.where(move[:, None], q, out)
        # The end of each sleeve is a clean ring.
        return out

    def _extend(self, p, v, notes, long):
        """Adds the skirt below the hips and the collar around the neck."""
        full = np.zeros((self.size, 3)); full[:self.n] = p
        ring = p[self.low]
        m = np.interp(ring[:, 1], self.ys, self.mid)
        ang = np.arctan2(ring[:, 0], ring[:, 2] - m)
        for i, row in enumerate(self.rows_down):
            f = (i + 1) / len(self.rows_down)
            y = ring[:, 1] * (1 - f) + (self.hem_y - 4) * f
            r = look_up(self.table, self.ys, y, ang)
            full[row] = np.c_[np.sin(ang) * r, y, np.interp(y, self.ys, self.mid) + np.cos(ang) * r]
        ring = p[self.top]
        c = ring.mean(0)
        tall = np.clip(notes["collar"] * long, 4.0, 7.5)
        self.collar_y = max(self.shoulder_y + tall, c[1] + 1.5)
        turn = np.arctan2(ring[:, 0] - c[0], ring[:, 2] - c[2])
        for i, row in enumerate(self.rows_up):
            f = (i + 1) / len(self.rows_up)
            goal = self.collar_y - 1.8 * np.cos(turn)  # lower in front
            full[row] = ring + np.c_[(ring[:, 0] - c[0]) * .05 * f, (goal - ring[:, 1]) * f, (ring[:, 2] - c[2]) * .05 * f + .35 * f]
        self.neck = c
        return full


def _centre(T, y):
    """The middle of the trunk, moving back to the middle of the neck higher up."""
    base = np.interp(y, T.ys, T.mid)
    w = step((y - T.armpit_y) / max(T.neck[1] - T.armpit_y, 1))
    return base * (1 - w) + (T.neck[2] - 1.0) * w


def flat(T, p):
    """Where each point of the closed jacket sits on its artwork: row, across (0 front or back middle, 1 side), side, and whether it is ahead of the side seam."""
    y, trunk = p[:, 1], T.is_arm < .5
    # Rows slope a little at the hem and the collar, so they follow the edges.
    row = np.interp(-y, [-T.collar_y - 1, -T.shoulder_y, -T.armpit_y, -T.hem_y], list(ROWS.values()))
    rows = np.linspace(y.min(), y.max(), 110)
    side = np.where(p[:, 0] >= 0, 1, -1)
    f, ahead = np.zeros(len(p)), np.zeros(len(p))
    for s in (1, -1):
        m = trunk & (side == s)
        tab = []
        for q in rows:
            near = abs(y[m] - q) < 1.6
            if near.sum() < 4:
                tab.append((np.nan, np.nan)); continue
            a, z = s * p[m, 0][near], p[m, 2][near]
            tab.append((a.max(), z[a > .9 * a.max()].mean()))
        tab = np.array(tab)
        for k in (0, 1):
            ok = ~np.isnan(tab[:, k]); tab[:, k] = ndimage.gaussian_filter1d(np.interp(rows, rows[ok], tab[ok, k]), 1.2)
        g = side == s
        most, zs = (np.interp(y[g], rows, tab[:, k]) for k in (0, 1))
        f[g] = np.clip(s * p[g, 0] / most, 0, 1)
        ahead[g] = p[g, 2] - (zs * f[g] + _centre(T, y[g]) * (1 - f[g]))
    return row, np.arcsin(f) / np.pi + f / 2, side, ahead


def _open(T, p, row, notes):
    """The closed shape with its two fronts pulled aside, bulging a little where the cloth has nowhere to go."""
    c = _centre(T, p[:, 1])
    d = np.c_[p[:, 0], p[:, 2] - c]
    ang, rad = np.arctan2(d[:, 0], d[:, 1]), np.hypot(*d.T)
    front = (abs(ang) < np.pi / 2) & (T.is_arm < .5)
    ys = np.linspace(p[:, 1].min(), p[:, 1].max(), 70)
    trunk = T.is_arm < .5
    table = np.array([_ring(p[trunk], ang[trunk], rad[trunk], y) for y in ys])
    for j in range(BINS):
        ok = ~np.isnan(table[:, j]); table[:, j] = np.interp(ys, ys[ok], table[ok, j])
    table = ndimage.gaussian_filter(table, (2, 2), mode=("nearest", "wrap"))
    # Half of the opening, in cm: narrow at the neck, wider at the hem.
    half = np.interp(row, [0, .12, .34, 1], [3.2, 4.2, 6.2, 8.5])
    first = np.clip(half / np.maximum(look_up(table, ys, p[:, 1], np.zeros(len(p))), 1), 0, .85)
    a = abs(ang) / (np.pi / 2)
    new = np.sign(np.where(p[:, 0] == 0, 1, p[:, 0])) * (first + abs(ang) * (1 - first / (np.pi / 2)))
    low = step((row - .1) / .3)
    r = rad + look_up(table, ys, p[:, 1], new) - look_up(table, ys, p[:, 1], ang) + low * (1.7 * np.sin(np.pi * np.clip(a, 0, 1)) + .9 * np.exp(-a / .12))
    out = p.copy()
    q = np.c_[np.sin(new) * r, np.cos(new) * r + c]
    out[front, 0], out[front, 2] = q[front].T
    return out


def _ring(p, ang, rad, y, reach=1.8):
    m = abs(p[:, 1] - y) < reach
    if m.sum() < 6:
        return np.full(BINS, np.nan)
    o = np.argsort(ang[m])
    return np.interp(GRID, ang[m][o], rad[m][o], period=2 * np.pi)


def pieces(T, p, notes, art):
    """Two finished meshes, closed and open, and what each of them hides."""
    row, across, side, ahead = flat(T, p)
    out, hide = {}, {}
    look = PBRMaterial(baseColorTexture=art, metallicFactor=0.0, roughnessFactor=0.9, doubleSided=True, name="jacket")
    for state in ("closed", "open"):
        q = p if state == "closed" else _open(T, p, row, notes)
        parts = [_body_half(T, p, q, s, row, across, ahead, notes, state) for s in (1, -1)] + [_sleeve(T, p, k) for k in (0, 1)]
        if state == "closed":
            _join(parts[0], parts[1])
        hide[state] = _hidden(T, parts[:2])
        P, N, UV, F, at = [], [], [], [], 0
        for a, b, c, f in parts:
            P.append(a); N.append(b); UV.append(c); F.append(f + at); at += len(a)
        out[f"jacket-{state}"] = trimesh.Trimesh(np.concatenate(P), np.concatenate(F), vertex_normals=np.concatenate(N), process=False,
                                                 visual=TextureVisuals(uv=np.concatenate(UV), material=look))
    return out, hide


def _join(a, b):
    """Both halves share the middle, so their normals agree there."""
    for h in (a, b):
        m = abs(h[0][:, 0]) < 1e-4
        h[1][m, 0] = 0
        h[1][m] /= np.linalg.norm(h[1][m], axis=1, keepdims=True)


def _body_half(T, p, q, s, row, across, ahead, notes, state):
    """One half of the trunk, cut at the armhole, the middle, the front edge and the hem."""
    normal = trimesh.Trimesh(p, T.faces, process=False).vertex_normals
    have = np.c_[p, normal, row, across, ahead, T.is_arm, q]  # 0-2 closed, 3-5 normal, 6 row, 7 across, 8 ahead, 9 arm, 10-12 final
    faces = T.faces
    def cut(field):
        nonlocal faces, have
        faces, M = split(faces, field)
        have = M @ have
    cut(.5 - have[:, 9])
    cut(s * have[:, 0])
    if state == "open":
        # The front moved, so its middle line has to be opened up from the closed shape's side of the cut.
        x = have[:, 0]
        mid = (abs(x) < 1e-4) & (have[:, 8] > 0)
        c = _centre(T, have[mid, 1])
        half = np.interp(have[mid, 6], [0, .12, .34, 1], [3.2, 4.2, 6.2, 8.5])
        r = np.hypot(have[mid, 10], have[mid, 12] - c)
        a = np.clip(half / np.maximum(r, 1), 0, .85)
        have[mid, 10], have[mid, 12] = s * np.sin(a) * r, c + np.cos(a) * r
    lean = .9 * np.cos(np.arctan2(have[:, 0], have[:, 2]))
    cut(have[:, 1] - T.hem_y - .0 * lean)
    gap = np.interp(have[:, 6], np.linspace(0, 1, len(notes["gap"])), notes["gap"])
    cut(np.where(have[:, 8] > 0, have[:, 7] - gap * .97 - 1e-4, 1.0 + 0 * gap))
    pos = have[:, 10:13]
    n = normal_of(pos, faces) if state == "open" else have[:, 3:6]
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    # Front and back have their own artwork, so the mesh is cut along the side seam.
    P, N, UV, F, at = [], [], [], [], 0
    for rear, way in ((0, 1), (1, -1)):
        f, M = split(faces, way * have[:, 8])
        x = .5 + .5 * s * (M @ have[:, 7]).clip(0, 1)
        P.append(M @ pos); N.append(M @ n); F.append(f + at); at += M.shape[0]
        UV.append(np.c_[(x * (FRONT - 4) + 2 + rear * FRONT) / WIDE, 1 - np.clip(M @ have[:, 6], .003, .997)])
    # Lining: the same shape turned inside out, just under the cloth and joined to it at the edges.
    rim = np.zeros(len(pos), bool)
    for loop in rims(faces):
        rim[loop] = True
    inside = pos - n * (.45 * ~rim)[:, None]
    fold = np.tile([(WIDE - LINING / 2) / WIDE, .5], (len(pos), 1))
    return [np.concatenate([*P, inside]), np.concatenate([*N, -n]), np.concatenate([*UV, fold]), np.concatenate([*F, faces[:, ::-1] + at])]


def normal_of(p, f):
    n = trimesh.Trimesh(p, f, process=False).vertex_normals.copy()
    L = _smooth_matrix(f, len(p))
    for _ in range(2):
        n = L @ n
    return n


def _sleeve(T, p, k):
    normal = trimesh.Trimesh(p, T.faces, process=False).vertex_normals
    faces, M = split(T.faces, np.where(p[:, 0] * (1 - 2 * k) > 0, T.is_arm - .5, -1.0))
    pos, n = M @ p, M @ normal
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    a, b, c = T.arms[k]
    t, away = T._along(pos, a, b, c)
    t = np.clip((t - t.min()) / (.985 - t.min()), 0, 1)
    # Around the arm: 0 on the outside, 1 on the inside, the same in front and behind.
    line = (c - a) / np.linalg.norm(c - a)
    out = np.cross(line, [0, 0, 1.0]); out /= np.linalg.norm(out)
    out *= np.sign(out[1])  # the outside of a raised arm points up
    ahead = np.cross(out, line); ahead *= np.sign(ahead[2])
    x, z = away @ out, away @ ahead
    turn = np.arctan2(abs(z), x) / np.pi  # 0 outside, 1 inside
    turn = .5 * turn + .5 * (1 - np.cos(np.pi * turn)) / 2
    slot = 2 * FRONT + (1 - k) * SLEEVE  # photo left is the wearer's right
    uv = np.c_[(slot + 2 + turn * (SLEEVE - 4)) / WIDE, 1 - np.clip(t, .003, .997)]
    return [pos, n, uv, faces]


def _hidden(T, halves):
    """For the layers under the jacket, by height: how far round from the front the cloth starts, and its distance from the middle in every direction."""
    pos = np.concatenate([h[0] for h in halves])
    ys = np.linspace(T.hem_y, T.collar_y, 40)
    edge, table = [], []
    for y in ys:
        q = pos[abs(pos[:, 1] - y) < 1.6]
        d = np.c_[q[:, 0], q[:, 2] - _centre(T, y)]
        a, rad = np.arctan2(d[:, 0], d[:, 1]), np.hypot(*d.T)
        edge.append(float(abs(a).min()))
        # The nearest cloth in each direction, which includes the lining.
        k = np.round((a + np.pi) / (2 * np.pi) * AROUND).astype(int) % AROUND
        near = np.array([rad[k == j].min() if (k == j).any() else np.nan for j in range(AROUND)])
        ok = ~np.isnan(near)
        table.append(np.interp(np.arange(AROUND), np.arange(AROUND)[ok], near[ok], period=AROUND).round(1).tolist())
    return dict(y=[round(float(y), 2) for y in ys], z=[round(float(_centre(T, y)), 2) for y in ys], edge=[round(e, 3) for e in edge], room=table)


ROOMY = np.linspace(.66, .62, 200)  # leg width of loose pants, so a long coat clears most pairs


def artwork_of(front, back):
    """front, back: a (photo, Cut) pair each, or None. Returns the flat artwork and the shape notes."""
    ahead = read(*front) if front else None
    behind = read(*back, "back") if back else None
    seen, arms, cloth, notes = ahead or behind
    if not ahead:
        return atlas(front_of(seen, cloth), arms, seen, cloth), notes
    return atlas(seen, arms, behind[0] if behind else back_of(seen, cloth), cloth), notes


def jacket_pieces(T, S, P, v, joints, art, notes):
    """The jacket closed and open, for the body v. Its notes tell the app how to make room inside, and how to reshape it later."""
    notes = {k: np.round(np.asarray(x, float), 4).tolist() for k, x in notes.items()}  # as saved, so reshaping gives the same jacket
    shirt, legs = S.build(v), P.build(v, ROOMY)
    p = T.build(v, joints, notes, [shirt, shirt_over(S, P, shirt, legs)], S.used, legs)
    made, hide = pieces(T, p, notes, art)
    arms = [[[round(float(x), 2) for x in j] for j in a] for a in T.arms]
    made["jacket-closed"].metadata = {"hide": hide, "arms": arms, "notes": notes}
    return made
