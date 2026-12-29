"""Shoes on any fitted body, from a standard shape or a photo-to-3D shape. A shoe is kept as a left shoe: x outward, y up, z to the toe, cm, heel at z = 0."""
import io

import numpy as np
import torch
import trimesh
from PIL import Image
from scipy import ndimage, optimize
from scipy.spatial import ConvexHull, cKDTree

import shoe_shapes
from shots import raster, turn

LONG = shoe_shapes.LONG


# ---------- lining a photo-to-3D shape up ----------

def seen(v, f, views=None, size=320):
    """Faces that can be seen from somewhere outside."""
    views = views or [(a, b) for b in (-25, 12, 45) for a in range(0, 360, 40)] + [(0, 89), (0, -89), (90, 70), (270, 70)]
    c, s, hit = (v.max(0) + v.min(0)) / 2, .95 * size / np.linalg.norm(np.ptp(v, axis=0)), np.zeros(len(f), bool)
    for a, b in views:
        q = (v - c) @ turn(a, b).T * s
        q[:, :2] += size / 2
        face = raster(q, f, size)[0]
        hit[face[face >= 0]] = True
    return hit


def heal(mesh, n=256, reach=1.005):
    """A sealed copy. Walls thinner than the grid come out of the tool as dotted lines; here they get a real thickness, and closed hollows are filled."""
    from skimage import measure
    pitch = 2 * reach / n
    q = (np.asarray(mesh.vertices) + reach) / pitch
    wall = np.zeros((n + 9,) * 3, bool)
    for w in (np.floor(q + 1e-3), np.ceil(q - 1e-3)):  # each point lies between two grid nodes
        wall[tuple(w.astype(int).T + 4)] = True
    wall = ndimage.binary_dilation(wall, np.ones((3, 3, 3)))
    label, _ = ndimage.label(~wall)
    solid = ndimage.binary_erosion(label != label[0, 0, 0], ndimage.generate_binary_structure(3, 1))
    v, f, _, _ = measure.marching_cubes(ndimage.gaussian_filter(solid.astype(np.float32), 1.1), .42)
    out = trimesh.Trimesh((v - 4) * pitch - reach, f[:, ::-1], process=False)
    if out.volume < 0:
        out.invert()
    parts = out.split(only_watertight=False)
    big = max(len(p.faces) for p in parts)
    out = trimesh.util.concatenate([p for p in parts if len(p.faces) > .02 * big])
    trimesh.smoothing.filter_taubin(out, iterations=10)
    return out


def slim(mesh, faces=22000):
    """Leaves out the inner walls nobody can see, then simplifies."""
    import fast_simplification
    mesh = heal(mesh)
    v, f = np.asarray(mesh.vertices), np.asarray(mesh.faces)
    keep = np.zeros(len(v)); keep[f[seen(v, f)].ravel()] = 1
    near = keep[f].max(1)
    for _ in range(3):
        keep[f[near > 0].ravel()] = 1; near = keep[f].max(1)
    f = f[near > 0]
    used, inv = np.unique(f, return_inverse=True)
    v, f = v[used], inv.reshape(-1, 3)
    if len(f) > faces:
        v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int64), target_count=faces)
    return np.asarray(v, float), np.asarray(f)


def _plan(v, size=96):
    """The shoe seen from above, heel at the left."""
    im = np.zeros((size, size), bool)
    p = np.clip(((v[:, [2, 0]]) / LONG * (size * .8) + [size * .1, size / 2]).astype(int), 0, size - 1)
    im[p[:, 1], p[:, 0]] = True
    return ndimage.binary_fill_holes(ndimage.binary_closing(im, iterations=2))


def straighten(v):
    """Returns the 3x3 turn (with scale) and shift that bring the shape into a left shoe's place, and how sure each choice was."""
    low = v[v[:, 1] < v[:, 1].min() + .25 * np.ptp(v[:, 1])]
    q = v[:, [0, 2]] - v[:, [0, 2]].mean(0)
    hull = q[ConvexHull(q).vertices]
    angles = np.radians(np.arange(0, 180, 1))
    spans = [np.ptp(hull @ [np.cos(a), np.sin(a)]) for a in angles]
    a = angles[int(np.argmax(spans))]
    axis = np.array([np.cos(a), np.sin(a)])
    best = None
    for way in (1, -1):
        z = np.array([axis[0] * way, 0, axis[1] * way])
        for side in (1, -1):  # -1: it is a right shoe, so it is mirrored
            x = np.cross([0, 1, 0], z) * side
            R = np.stack([x, [0, 1, 0], z])
            p = v @ R.T
            k = LONG / np.ptp(p[:, 2])
            off = np.array([-(p[:, 0].max() + p[:, 0].min()) / 2 * k, -p[:, 1].min() * k, -p[:, 2].min() * k])
            p = p * k + off
            back, toe = p[p[:, 2] < .3 * LONG, 1].max(), p[p[:, 2] > .75 * LONG, 1].max()
            wide = lambda lo, hi: np.ptp(p[(p[:, 2] > lo * LONG) & (p[:, 2] < hi * LONG)][:, 0])
            score = _like(p) * 4 + np.clip((back - toe) / 6, -1, 1) + np.clip((wide(.6, .75) - wide(.08, .25)) / 4, -1, 1)
            if best is None or score > best[0]:
                best = (score, R * k, off, way, side)
    return best[1:]


# ---------- coloring from the photo ----------

def _project(p, cam):
    """cam: yaw, pitch, roll, scale, x, y, perspective. p is centred and about one unit long."""
    yaw, pitch, roll, s, tx, ty, near = cam
    q = p @ turn(yaw, pitch).T
    c, d = np.cos(np.radians(roll)), np.sin(np.radians(roll))
    g = s / (1 + near * q[:, 2])
    return np.c_[(q[:, 0] * c - q[:, 1] * d) * g + tx, (q[:, 0] * d + q[:, 1] * c) * g + ty, q[:, 2]]


def _shadow(q, size):
    im = np.zeros((size, size), bool)
    i = np.round(q[:, :2] * size).astype(int)
    ok = ((i >= 0) & (i < size)).all(1)
    im[i[ok, 1], i[ok, 0]] = True
    return ndimage.binary_closing(np.pad(im, 3), iterations=2)[3:-3, 3:-3]


def find_camera(v, mask):
    """Where the photo was taken from, by matching outlines. mask: square, True on the shoe. Returns the camera and the share of the outlines that agree."""
    c, k = (v.max(0) + v.min(0)) / 2, np.ptp(v, axis=0).max()
    p = (v - c) / k
    few = p[np.random.default_rng(0).choice(len(p), min(len(p), 9000), False)]
    small = lambda n: np.asarray(Image.fromarray(mask).resize((n, n), Image.BOX).convert("L")) > 127 if mask.dtype != bool else np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).resize((n, n), Image.BOX)) > 127
    m = small(72)
    ys, xs = np.where(m)
    box = np.array([xs.min(), ys.min(), xs.max() + 1, ys.max() + 1]) / 72
    tries = []
    for near in (.15, .45):
        for pitch in (0, 12, 25, 40, 58, 75):
            for yaw in range(0, 360, 10):
                q = _project(few, (yaw, pitch, 0, 1, 0, 0, near))
                lo, hi = q[:, :2].min(0), q[:, :2].max(0)
                s = np.sqrt(np.prod((box[2:] - box[:2]) / (hi - lo)))
                t = (box[2:] + box[:2]) / 2 - s * (hi + lo) / 2
                q[:, :2] = q[:, :2] * s + t
                a = _shadow(q, 72)
                tries.append(((a & m).sum() / (a | m).sum(), (yaw, pitch, 0, s, *t, near)))
    tries.sort(key=lambda t: -t[0])
    goal, n = ndimage.gaussian_filter(small(144).astype(float), 1), 144

    def miss(x):
        cam = (x[0] * 30, x[1] * 30, x[2] * 30, x[3], x[4], x[5], x[6])
        if not -.02 < cam[6] < .9 or not -20 < cam[1] < 89:
            return 9
        a = ndimage.gaussian_filter(_shadow(_project(few, cam), n).astype(float), 1)
        return 1 - np.minimum(a, goal).sum() / np.maximum(a, goal).sum() + .002 * x[2] ** 2

    done, used = [], []
    for score, cam in tries:
        if any(abs((cam[0] - u[0] + 180) % 360 - 180) < 25 and abs(cam[1] - u[1]) < 20 for u in used):
            continue
        used.append(cam)
        x0 = np.array([cam[0] / 30, cam[1] / 30, 0, *cam[3:]])
        simplex = np.vstack([x0, x0 + np.diag([.25, .25, .1, .05, .03, .03, .12])])
        r = optimize.minimize(miss, x0, method="Nelder-Mead", options=dict(initial_simplex=simplex, maxfev=260, xatol=1e-3, fatol=1e-4))
        done.append((1 - r.fun, (r.x[0] * 30, r.x[1] * 30, r.x[2] * 30, *r.x[3:])))
        if len(used) == 3:
            break
    done.sort(key=lambda t: -t[0])
    return done[0][1], done[0][0]


def paint(v, f, photo, mask, cam, place):
    """A color for each point: from the photo where it shows, then from the other side of the shoe, then from the nearest painted point."""
    c, k = (v.max(0) + v.min(0)) / 2, np.ptp(v, axis=0).max()
    size = photo.width
    q = _project((v - c) / k, cam)
    q[:, :2] *= size
    face, depth, _ = raster(np.c_[q[:, :2], q[:, 2]], f, size)
    n = trimesh.Trimesh(v, f, process=False).vertex_normals
    eye = -turn(cam[0], cam[1])[2]
    facing = n @ eye
    i = np.clip(np.round(q[:, :2]).astype(int), 0, size - 1)
    nearest = ndimage.minimum_filter(np.where(np.isfinite(depth), depth, 9), 3)[i[:, 1], i[:, 0]]
    inside = ndimage.binary_erosion(mask, iterations=5)
    rgb = np.asarray(photo.convert("RGB")).astype(float)
    good = (q[:, 2] < nearest + .02) & (facing > .22) & inside[i[:, 1], i[:, 0]]
    col = np.stack([ndimage.map_coordinates(rgb[..., j], [q[:, 1], q[:, 0]], order=1, mode="nearest") for j in range(3)], 1)
    p = v @ place[0].T + place[1]
    done, out = good.copy(), np.where(good[:, None], col, 0)
    nn = n @ (place[0] / np.linalg.norm(place[0][1])).T
    flip = np.array([-1, 1, 1])
    key = lambda pts, nor: np.c_[pts, nor * 1.2]
    tree = cKDTree(key(p[good], nn[good]))
    d, j = tree.query(key(p[~good] * flip, nn[~good] * flip))
    other = np.where(~good)[0]
    ok = d < 1.6
    out[other[ok]], done[other[ok]] = col[good][j[ok]], True
    # What is left: the same height counts more than the same place, so soles stay sole colored.
    rest = np.where(~done)[0]
    if len(rest):
        known = np.where(good & (facing > .45))[0]
        known = known if len(known) > 300 else np.where(good)[0]
        known = np.random.default_rng(0).choice(known, min(len(known), 4000), False)
        side = nn * [[1, 1, 1]]
        side[:, 0] = np.abs(side[:, 0])
        like = np.c_[np.abs(p[:, :1]) * .3, p[:, 1:2] * 2.0, p[:, 2:] * .2, side * 2.5]
        d, j = cKDTree(like[known]).query(like[rest], k=min(150, len(known)))
        d = 1 / (d + .3)
        pick = np.median(out[known][j], 1)  # many places, so a shadow or a highlight doesn't spread
        out[rest] = .7 * pick + .3 * (out[known][j] * d[..., None]).sum(1) / d.sum(1, keepdims=True)
    L = None
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    from scipy import sparse
    A = sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(v),) * 2).tocsr(); A = A + A.T
    L = sparse.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
    soft = out.copy()
    for _ in range(25):
        soft = np.where(good[:, None], out, L @ soft)
    # Faces that show in the photo take the photo itself, and so do their mirror images. The others keep a plain color.
    m = (p * flip - place[1]) @ np.linalg.inv(place[0]).T
    qm = _project((m - c) / k, cam)
    qm[:, :2] *= size
    im = np.clip(np.round(qm[:, :2]).astype(int), 0, size - 1)
    near = ndimage.minimum_filter(np.where(np.isfinite(depth), depth, 9), 3)[im[:, 1], im[:, 0]]
    twin = np.zeros(len(v), bool)
    twin[other[ok]] = True
    twin &= inside[im[:, 1], im[:, 0]] & (qm[:, 2] < near + .05)
    corner = np.full((len(f), 3, 2), 3.0)  # a white spot in the picture
    a, b = good[f].all(1), twin[f].all(1)
    corner[a], corner[b] = q[f[a], :2], qm[f[b], :2]
    grown = rgb.copy()
    away, at = ndimage.distance_transform_edt(~ndimage.binary_erosion(mask, iterations=2), return_indices=True)
    grown = np.where(((away > 0) & (away < 40))[..., None], rgb[at[0], at[1]], 255.0)
    grown[away == 0] = rgb[away == 0]
    return soft.clip(0, 255), good.mean(), dict(corner=corner / size, plain=~(a | b), image=Image.fromarray(grown.astype(np.uint8)))


def _linear(c):
    c = np.asarray(c) / 255
    c = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    return (c * 255).round().astype(np.uint8)  # files keep point colors in linear light


def _settle(v, f, colors, art, quality=82):
    """A shoe ready for any body. Points on the edge between the photo and plain color are doubled, so each has one color and one place in the photo."""
    corner, plain = art["corner"], art["plain"]
    key = np.c_[f.ravel(), np.repeat(plain, 3), np.round(corner.reshape(-1, 2) * 4096)].astype(np.int64)
    u, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    pic = io.BytesIO()
    art["image"].save(pic, "JPEG", quality=quality)
    return dict(v=v[u[:, 0]], f=inv.reshape(-1, 3), c=np.where(u[:, 1:2] == 1, _linear(colors)[u[:, 0]], 255).astype(np.uint8),
                uv=corner.reshape(-1, 2)[first] * [1, -1] + [0, 1], image=Image.open(pic))


def from_tool(mesh, photo, mask):
    """photo and mask: the square cut-out the shape was made from."""
    v, f = slim(mesh)
    cam, fit = find_camera(v, mask)
    R, off, way, side = straighten(v)
    colors, share, art = paint(v, f, photo, mask, cam, (R, off))
    if np.linalg.det(R) < 0:
        f, art["corner"] = f[:, ::-1], art["corner"][:, ::-1]
    return _settle(v @ R.T + off, f, colors, art), dict(outline=round(float(fit), 3), seen=round(float(share), 2), yaw=round(cam[0] % 360), pitch=round(cam[1]), mirrored=side < 0)


# ---------- standard shapes ----------

def palette(photo, mask):
    """Main colors of the shoe: upper, sole, laces."""
    rgb = np.asarray(photo.convert("RGB")).astype(float)
    m = ndimage.binary_erosion(mask, iterations=4)
    h, w = mask.shape
    cols = np.where(mask.any(0))[0]
    foot = np.array([np.where(mask[:, x])[0].max() for x in cols])
    tall = np.ptp(np.where(mask)[0])
    band = np.zeros_like(m)
    for x, y in zip(cols, foot):
        if y > np.percentile(foot, 40) - .05 * tall:
            band[max(0, int(y - .075 * tall)):y, x] = True
    band &= m
    upper = np.median(rgb[m & ~band], 0)
    light = lambda c: c / max(c.mean(), 1)
    sole = np.median(rgb[band], 0) if band.sum() > 50 else upper
    ys, xs = np.where(m)
    mid = m.copy(); mid[:int(ys.min() + .1 * tall)] = False; mid[int(ys.min() + .55 * tall):] = False
    px = rgb[mid]
    far = np.linalg.norm(px - upper, axis=1)
    laces = np.median(px[far > np.percentile(far, 92)], 0) if len(px) > 100 else upper
    if np.linalg.norm(laces - upper) < 45 or laces.sum() < upper.sum():
        laces = upper * .85
    if np.linalg.norm(sole - upper) < 28:
        sole = upper * .72 if upper.mean() < 150 else upper * .92
    lining = np.clip(upper * .7 + 60, 0, 235)
    return np.stack([upper, sole, laces, lining, lining])


def standard(kind, colors, faces=14000):
    """colors: from palette()."""
    import fast_simplification
    v, f, label = shoe_shapes.shape(kind)
    p, g = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int64), target_count=faces)
    label = label[cKDTree(v).query(p)[1]]
    return dict(v=np.asarray(p, float), f=np.asarray(g), c=_linear(colors)[label])


# ---------- on the body ----------

SIZE = {"slide": 1.05, "sandal": 1.05, "heel": 1.03, "flat": 1.05}  # outside length of a shoe compared with the foot
USUAL = 1.09
OPEN = ("slide", "sandal")
THICK = 5.1  # ball of the foot plus the leather over it, at a shoe length of 28
SKIN = (205, 192, 182, 255)
R_FOOT, R_BALL, L_FOOT, L_BALL = 55, 58, 64, 67  # where the bends sit among the body's 204 pose values


class Feet:
    """The feet of a fitted body, bent for a heel. Vertices keep the body's own order."""

    def __init__(self, body, identity, scales):
        from body import N_FACE, N_POSE, SCALES
        self.B, self.id, self.faces, J = body, identity, body.faces.numpy(), body.names.index
        self.base = torch.zeros(1, N_POSE).index_copy(1, torch.tensor(SCALES), scales)
        self.none = torch.zeros(1, N_FACE)
        self.J = {n: J("l_" + n) for n in ("lowleg", "foot", "ball")}
        v, j = self.pose(0)
        self.flat, self.low = v, v[:, 1].min()
        arm = np.array([any(k in body.names[m] for k in ("arm", "wrist", "thumb", "index", "middle", "ring", "pinky")) for m in body.main_joint])
        self.leg = (v[:, 1] < j["lowleg"][1] - 4) & ~arm
        self.left = self.leg & (v[:, 0] > 0)
        a = j["ball"] - j["foot"]
        self.ahead = np.array([a[0], 0, a[2]]) / np.hypot(a[0], a[2])
        self.out = np.cross([0, 1, 0], self.ahead)
        z = v[self.left & (v[:, 1] < self.low + 4)] @ self.ahead
        self.length = np.ptp(z)

    def pose(self, heel):
        """heel: how far the foot tips down, in radians. The toes stay flat on the ground."""
        p = self.base.clone()
        p[0, [R_FOOT, L_FOOT]], p[0, [R_BALL, L_BALL]] = heel, -heel
        with torch.no_grad():
            v, s = self.B.model(self.id, p, self.none, apply_correctives=False)
        return v[0].numpy(), {n: s[0, k, :3].numpy() for n, k in self.J.items()}


def _above(v, f, x, z):
    """Heights where a vertical line crosses the shape, lowest first."""
    t = v[f]
    a, b, c = (t[:, k][:, [0, 2]] for k in range(3))
    q = np.array([x, z])
    cr = lambda u, w: u[:, 0] * w[:, 1] - u[:, 1] * w[:, 0]
    d = cr(b - a, c - a)
    w0, w1, w2 = cr(b - q, c - q), cr(c - q, a - q), cr(a - q, b - q)
    hit = (np.abs(d) > 1e-9) & ((np.minimum(np.minimum(w0, w1), w2) >= 0) | (np.maximum(np.maximum(w0, w1), w2) <= 0))
    y = (w0 * t[:, 0, 1] + w1 * t[:, 1, 1] + w2 * t[:, 2, 1])[hit] / d[hit]
    y = np.sort(y)
    return y[np.r_[True, np.diff(y) > .05]] if len(y) else y


def insole(v, f):
    """Height of the surface the foot stands on, under the heel and under the ball."""
    out = []
    for lo, hi in ((.08, .17), (.62, .72)):
        found = []
        for z in np.linspace(lo, hi, 4) * LONG:
            near = v[(np.abs(v[:, 2] - z) < .6) & (v[:, 1] < v[:, 1].min() + 6)]
            mid = (near[:, 0].min() + near[:, 0].max()) / 2 if len(near) else 0
            for x in (mid - .7, mid, mid + .7):
                y = _above(v, f, x, z)
                if lo > .5 and len(y) > 1 and (len(y) < 4 or y[2] - y[1] < 2.5):  # solid toe: the foot fits under the top of it
                    found.append(max(y[-1] - THICK, y[0] + .4) if y[-1] > 3.5 else y[-1])
                elif len(y) > 1:
                    found.append(y[1])
        out.append(float(np.median(found)) if found else 1.0)
    # The tool sometimes fills a tall shaft like a block. The foot stands about 3 cm above the gap under the arch (1.4 to 4.7 on good shapes), so far above it is not a floor.
    under = [0.0]
    for z in (.25, .3, .35):
        near = v[(np.abs(v[:, 2] - z * LONG) < .6) & (v[:, 1] < v[:, 1].min() + 14)]
        mid = (near[:, 0].min() + near[:, 0].max()) / 2 if len(near) else 0
        low = [y[0] for x in (mid - .7, mid, mid + .7) if len(y := _above(v, f, x, z * LONG))]
        under += [float(np.median(low))] if low else []
    if out[0] > max(under) + 6:
        out[0] = max(under) + 3
    return out


def _front(shoe):
    """Where the opening ends, along the length: from there on the upper is over the foot."""
    v, f = shoe["v"], shoe["f"]
    heel, ball = insole(v, f)
    for z in np.arange(.2, .95, .02) * LONG:
        t = np.clip((z / LONG - .15) / .5, 0, 1)
        bed = heel + (ball - heel) * t * t * (3 - 2 * t)
        near = v[np.abs(v[:, 2] - z) < .5]
        near = near[near[:, 1] < near[:, 1].min() + 5] if len(near) else np.zeros((1, 3))
        mid = (near[:, 0].min() + near[:, 0].max()) / 2
        shut = 0
        for x in (mid - .5, mid, mid + .5):
            y = _above(v, f, x, z)
            shut += len(y) > 1 and y[-1] > bed + 3
        if shut >= 2:
            return z
    return .9 * LONG


def _like(v):
    """How much a shape looks like a shoe from above, from 0 to 1. Real ones reach about .8 or more; pairs and cloth stay under .6."""
    mine, std = _plan(v), _plan(shoe_shapes.shape("loafer")[0])
    return max((np.roll(mine, s, 0) & std).sum() / (np.roll(mine, s, 0) | std).sum() for s in range(-4, 5))


def doubt(shoe, kind):
    """True if the shape made from the photo is probably wrong, so the standard one is the better start. The person can still choose.

    A photo from the front doesn't show the heel, and the tool then likes to invent a high one.
    """
    heel, ball = insole(shoe["v"], shoe["f"])
    high = heel - ball > {"heel": 14, "boot": 6, "tallboot": 6}.get(kind, 3.6) or (kind == "flat" and shoe["v"][:, 1].max() > 12)
    return bool(high or _like(shoe["v"]) < .7)


def _wall(origin, point, v, f, beyond=4.0):
    """How far along the line from origin through point the shoe is first met. Infinite if it isn't."""
    d = point - origin
    r = np.linalg.norm(d, axis=1, keepdims=True)
    d = d / np.maximum(r, 1e-6)
    t = torch.from_numpy(v[f].astype(np.float32))
    a, e1, e2 = t[:, 0], t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
    out = []
    for o, w, far in zip(torch.from_numpy(origin.astype(np.float32)).split(64), torch.from_numpy(d.astype(np.float32)).split(64), torch.from_numpy(r[:, 0].astype(np.float32)).split(64)):
        h = torch.linalg.cross(w[:, None].expand(-1, len(a), -1), e2[None].expand(len(w), -1, -1))
        det = (e1[None] * h).sum(-1)
        inv = 1 / torch.where(det.abs() < 1e-9, torch.full_like(det, 1e9), det)
        s = o[:, None] - a[None]
        u = (s * h).sum(-1) * inv
        q = torch.linalg.cross(s, e1[None].expand(len(w), -1, -1))
        b = (w[:, None] * q).sum(-1) * inv
        k = (e2[None] * q).sum(-1) * inv
        ok = (u >= -1e-4) & (b >= -1e-4) & (u + b <= 1.0001) & (k > .3) & (k < far[:, None] + beyond) & (det.abs() > 1e-9)
        out.append(torch.where(ok, k, torch.full_like(k, np.inf)).min(1).values)
    return torch.cat(out).numpy()


def _room(p, leg, j, spare=.6):
    """A boot shaft goes around the leg: it moves to the middle of it, and gets wider or deeper where the leg needs more."""
    base = j["foot"][1] + 3
    top = p[:, 1].max()
    if top < base + 3:
        return p
    ys, grow, mids, move, wide = np.arange(base, top + 1, 1.0), [], [], [], 0
    for y in ys:
        a, b = p[np.abs(p[:, 1] - y) < 1.2][:, [0, 2]], leg[np.abs(leg[:, 1] - y) < 1.8][:, [0, 2]]
        if len(a) < 12 or len(b) < 6 or np.ptp(a, axis=0).min() < .93 * wide:  # near a slanted rim only part of the ring is left
            if not mids:
                return p
            grow.append(grow[-1]); mids.append(mids[-1]); move.append(move[-1]); continue
        wide = np.ptp(a, axis=0).min()
        c, m = (a.min(0) + a.max(0)) / 2, (b.min(0) + b.max(0)) / 2
        go = np.clip(m - c, -2.5, 2.5)
        need, have = np.ptp(b, axis=0) / 2 + spare + np.abs(m - c - go), np.ptp(a, axis=0) / 2 - .3
        grow.append(np.clip(need / have, 1, 1.5)); mids.append(c); move.append(go)
    even = lambda q: ndimage.gaussian_filter1d(np.array(q), 2, axis=0, mode="nearest")
    grow = even(ndimage.maximum_filter1d(np.array(grow), 5, axis=0, mode="nearest"))
    t = np.clip((p[:, 1] - base + 2) / 6, 0, 1)
    t = (t * t * (3 - 2 * t))[:, None]
    at = lambda q: np.stack([np.interp(p[:, 1], ys, q[:, i]) for i in (0, 1)], 1)
    c, out = at(even(mids)), p.copy()
    out[:, [0, 2]] = c + (p[:, [0, 2]] - c) * (1 + (at(grow) - 1) * t) + at(even(move)) * t
    return out


def put_on(feet, shoe, kind):
    """Returns the pair, the skin of the lower legs as it shows around them, and how far the body goes up."""
    v, f = shoe["v"], shoe["f"]
    k = SIZE.get(kind, USUAL) * feet.length / LONG
    heel, ball = (h * k for h in insole(v, f))
    drop = np.clip(heel - ball, -.5, 13)
    # The angle at which the heel sits that much higher than the ball of the foot.
    lo, hi = -.1, 1.0
    for _ in range(9):
        mid = (lo + hi) / 2
        w, j = feet.pose(mid)
        z = w @ feet.ahead - j["foot"] @ feet.ahead
        back, front = w[feet.left & (z < z[feet.left].min() + 4), 1].min(), w[feet.left & (z > .55 * z[feet.left].max()), 1].min()
        lo, hi = (mid, hi) if back - front < drop else (lo, mid)
    z0 = z[feet.left & (w[:, 1] < back + 5)].min()
    lift = heel + .1 - back
    w = w + [0, lift, 0]
    j = {n: p + [0, lift, 0] for n, p in j.items()}
    foot = w[feet.left & (w[:, 1] < heel + 5)]
    # Across: the middle of the shoe under the middle of the foot, at the heel and at the ball.
    local = lambda p: np.c_[(p - j["foot"]) @ feet.out, p[:, 1], (p - j["foot"]) @ feet.ahead - z0]
    q = local(foot)
    p = v * k
    long = np.ptp(p[:, 2])
    spare = long - np.ptp(q[:, 2])
    p[:, 2] -= .32 * spare
    centre = lambda a, lo, hi: np.mean([np.quantile(a[(a[:, 2] > lo) & (a[:, 2] < hi) & (a[:, 1] < heel + 4), 0], x) for x in (.02, .98)])
    ends = [(1.5, 5), (14, 18)]
    shift = [centre(q, *e) - centre(p, *e) for e in ends]
    p[:, 0] += np.interp(p[:, 2], [3.2, 16], shift)
    need = np.ptp(q[(q[:, 2] > 14) & (q[:, 2] < 18), 0]) + .5
    have = np.ptp(p[(p[:, 2] > 14) & (p[:, 2] < 18) & (p[:, 1] < heel + 3), 0])
    wide = np.clip(need / have, 1, 1.18)
    p[:, 0] = (p[:, 0] - centre(p, *ends[1])) * wide + centre(p, *ends[1])
    p = j["foot"] * [1, 0, 1] + p[:, :1] * feet.out + p[:, 1:2] * [0, 1, 0] + (p[:, 2:] + z0) * feet.ahead
    p = _room(p, w[feet.left], j)
    # Skin: a line runs down the leg and along the foot. Where the shoe is met on the way out from it, the shoe covers the skin.
    side = np.where(feet.left)[0]
    s = w[side]
    toe = foot[np.argsort(foot @ feet.ahead)[-30:]].mean(0)
    line = [j["lowleg"], j["foot"] + [0, 0, 0], j["ball"] + [0, .6, 0], toe - feet.ahead * 1.5]
    near, dist = None, np.full(len(s), np.inf)
    for a, b in zip(line[:-1], line[1:]):
        t = np.clip(((s - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
        c = a + t[:, None] * (b - a)
        d = np.linalg.norm(s - c, axis=1)
        near = c if near is None else np.where((d < dist)[:, None], c, near)
        dist = np.minimum(dist, d)
    reach = s[:, 1] < p[:, 1].max() + 1
    wall = np.full(len(s), np.inf)
    wall[reach] = _wall(near[reach], s[reach], p, f)
    g = feet.faces[feet.left[feet.faces].all(1)]
    # The same once more, level, for the ankle and shin: a slanted line can slip out through the opening.
    a, b = j["foot"], j["lowleg"]
    t = np.clip((s[:, 1] - a[1]) / (b[1] - a[1]), 0, 1)[:, None]
    level = np.where(t > 0, a + t * (b - a), a) * [1, 0, 1] + s * [0, 1, 0]
    shin = reach & (s[:, 1] > a[1] - 1)
    flat = _wall(level[shin], s[shin], p, f) / np.maximum(np.linalg.norm(s - level, axis=1)[shin], 1e-6)
    dist = np.linalg.norm(s - near, axis=1)
    wall[shin] = np.minimum(wall[shin], flat * dist[shin])
    covered = np.zeros(len(w), bool)
    covered[side[np.isfinite(wall)]] = True
    if kind not in OPEN:  # nothing shows ahead of the opening
        covered[side[(local(s)[:, 2] > _front(shoe) * k - .32 * spare) & (s[:, 1] < j["foot"][1] + 1.5)]] = True
    r = np.linalg.norm(s - near, axis=1)
    ratio = np.ones(len(w))
    ratio[side] = np.clip(np.where(np.isfinite(wall), wall - .4, np.inf) / np.maximum(r, 1e-6), .55, 1)
    e = np.concatenate([g[:, [0, 1]], g[:, [1, 2]], g[:, [2, 0]]])
    for _ in range(2):  # the neighbours come in too, then evened out
        low = ratio.copy()
        np.minimum.at(low, e[:, 0], ratio[e[:, 1]]); np.minimum.at(low, e[:, 1], ratio[e[:, 0]])
        ratio = low
    count = np.maximum(np.bincount(e.ravel(), minlength=len(w)), 1)
    for _ in range(4):
        ratio = (ratio + (np.bincount(e[:, 0], ratio[e[:, 1]], len(w)) + np.bincount(e[:, 1], ratio[e[:, 0]], len(w))) / count) / 2
    ratio[covered] *= .86  # skin just inside an edge goes in further, so it can't come through the leather
    w = w.copy()
    w[side] = near + (s - near) * ratio[side][:, None]
    hide = covered.copy()  # keeps a little skin past the edge, so no gap shows inside the opening
    for _ in range(2):
        touch = g[~hide[g].all(1)]
        hide[touch.ravel()] = False
    g = g[~hide[g].all(1)]
    n = trimesh.Trimesh(w, feet.faces, process=False).vertex_normals
    return shoe | dict(v=p, home=v), dict(v=w, f=g, n=n), dict(lift=float(lift), heel=float(heel), ball=float(ball), angle=float(np.degrees(mid)), wide=float(wide), covered=int(covered.sum()))


def _pair(v, f):
    """Both sides: the left, and its mirror image."""
    return np.r_[v, v * [-1, 1, 1]], np.r_[f, f[:, ::-1] + len(v)]


def _normals(v, f):
    """Smooth across doubled points."""
    one, inv = np.unique(np.round(v, 4), axis=0, return_inverse=True)
    inv = inv.ravel()
    return trimesh.Trimesh(one, inv[f], process=False).vertex_normals[inv]


def pieces(worn, skin, info, feet, notes=None):
    """The pair, and the lower legs that go in them. The rest of the body moves up by lift."""
    from trimesh.visual.material import PBRMaterial
    from trimesh.visual.texture import TextureVisuals
    v, f, c = worn["v"], worn["f"], worn["c"]
    n, (v2, f2) = _normals(v, f), _pair(v, f)
    kw = {"baseColorTexture": worn["image"]} if "image" in worn else {}
    uv = worn.get("uv", np.zeros((len(v), 2)))
    look = TextureVisuals(uv=np.r_[uv, uv], material=PBRMaterial(metallicFactor=0.0, roughnessFactor=0.75, name="shoes", **kw))
    look.vertex_attributes["color"] = np.c_[np.r_[c, c], np.full(len(v2), 255)].astype(np.uint8)
    pair = trimesh.Trimesh(v2, f2, vertex_normals=np.r_[n, n * [-1, 1, 1]], process=False, visual=look)
    used, inv = np.unique(skin["f"], return_inverse=True)
    sv, sf = _pair(skin["v"][used], inv.reshape(-1, 3))
    n = skin["n"][used]
    legs = trimesh.Trimesh(sv, sf, vertex_normals=np.r_[n, n * [-1, 1, 1]], process=False,
                           visual=TextureVisuals(material=PBRMaterial(baseColorFactor=SKIN, metallicFactor=0.0, roughnessFactor=0.8, name="mannequin")))
    pair.metadata = {"lift": round(info["lift"] + float(feet.low), 2), "knee": round(float(feet.flat[feet.leg, 1].max() - feet.low), 2), **(notes or {})}
    if "image" in worn:  # the shoe before it was put on, to fit it to another body later
        pair.vertex_attributes["home"] = np.r_[worn["home"], worn["home"]].astype(np.float32)
    return pair, legs


def both(feet, kind, colors, photo=None):
    """Everything in a pair of shoes' file: the standard shape, and the one made from the photo if there is one."""
    notes = {"kind": kind, "colors": np.asarray(colors).round().astype(int).tolist()}
    out = {}
    for name, one in (("photo", photo), ("standard", standard(kind, np.array(notes["colors"])))):
        if one:
            out[f"shoes-{name}"], out[f"feet-{name}"] = pieces(*put_on(feet, one, kind), feet, notes)
    return out


def again(glb):
    """What both() needs to fit a finished file to another body: the kind, the colors and the shoe from the photo."""
    found = trimesh.load(io.BytesIO(glb), file_type="glb", process=False).geometry
    notes = found["shoes-standard"].metadata
    photo = None
    if "shoes-photo" in found:
        m = found["shoes-photo"]
        half = len(m.vertices) // 2
        photo = dict(v=np.asarray(m.vertex_attributes["_home"][:half], float), f=np.asarray(m.faces[:len(m.faces) // 2]), uv=np.asarray(m.visual.uv[:half]),
                     c=np.asarray(m.visual.vertex_attributes["color"][:half, :3]), image=m.visual.material.baseColorTexture)
    return notes["kind"], notes["colors"], photo
