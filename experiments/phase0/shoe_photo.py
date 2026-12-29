"""Cut one shoe out of a product photo, whichever way it is turned and whether it is alone or in a pair."""
from dataclasses import dataclass, field

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import ConvexHull

import sam

GOOD = 0.6
SPOTS = [(x, y) for y in (.38, .5, .62, .75) for x in (.3, .42, .5, .58, .7)]


@dataclass
class Cut:
    score: float
    notes: list = field(default_factory=list)
    mask: np.ndarray | None = None  # one shoe, at the photo's size
    box: tuple = ()  # left, top, right, bottom


def _backdrop(rgb):
    """How unlike the photo's border each pixel is."""
    edge = np.concatenate([rgb[:6].reshape(-1, 3), rgb[:, :6].reshape(-1, 3), rgb[:, -6:].reshape(-1, 3)])
    return np.linalg.norm(rgb - np.median(edge, 0), axis=2)


def _hull(m):
    ys, xs = np.where(m)
    d = ImageDraw.Draw(im := Image.new("1", m.shape[::-1]))
    p = np.c_[xs, ys]
    d.polygon([tuple(map(int, q)) for q in p[ConvexHull(p + np.random.default_rng(0).random(p.shape) * .01).vertices]], fill=1)
    return np.asarray(im)


def _main(m, spot):
    lab, n = ndimage.label(ndimage.binary_opening(m))
    if not n:
        return m & False
    here = lab[int(spot[1] * 255), int(spot[0] * 255)]
    return ndimage.binary_fill_holes(lab == here) if here else m & False


def _one(m, whole):
    """The largest solid part of m that lies in whole."""
    lab, n = ndimage.label(ndimage.binary_opening(m) & whole)
    return ndimage.binary_fill_holes(lab == 1 + np.argmax(np.bincount(lab.ravel())[1:])) if n else m & False


def _split(emb, whole, ratio):
    """Two shoes in one outline: returns each of them, the front one first. None if it is one shoe.

    Asks for the left part without the right, and the other way round. Two shoes are each about as tall as both together; the parts of one shoe are not.
    """
    deep, (ys, xs) = ndimage.distance_transform_edt(whole), np.where(whole)
    left, wide, top, tall = xs.min(), np.ptp(xs), ys.min(), np.ptp(ys) + 1
    if wide < .5 * tall / ratio:  # too narrow for two, such as one tall boot
        return None
    sides, (yy, xx) = [], np.ogrid[:256, :256]
    for lo, hi in ((0, .45), (.55, 1)):
        d, points = deep.copy(), []
        d[:, :int(left + lo * wide)] = 0; d[:, int(left + hi * wide):] = 0
        while len(points) < 3 and d.max() > 0:
            y, x = np.unravel_index(d.argmax(), d.shape)
            points.append((x / 255, y / 255))
            d[(yy - y) ** 2 + (xx - x) ** 2 < max(deep[y, x], 8) ** 2] = 0
        sides.append(points)
    best = None
    for p in sides[0]:
        for q in sides[1]:
            (la, ta), (lb, tb) = sam.masks(emb, [p, q], [1, 0]), sam.masks(emb, [p, q], [0, 1])
            second = [_one(l > 0, whole) for l in lb]
            for a, t in zip((_one(l > 0, whole) for l in la), ta):
                for b, u in zip(second, tb):
                    if min(a.sum(), b.sum()) < .2 * whole.sum():
                        continue
                    share, shared = (a | b).sum() / whole.sum(), (a & b).sum() / min(a.sum(), b.sum())
                    rows = [np.where(m)[0] for m in (a, b)]
                    high, low = min(np.ptp(r) + 1 for r in rows) / tall, (min(r.max() for r in rows) - top) / tall
                    if shared > .1 or min(high, low) < .7 or share + high + low < 2.25:
                        continue
                    score = min(t, u) + share - 2 * shared + .5 * high
                    if best is None or score > best[0]:
                        best = score, a, b
    if not best:
        return None
    # Soles and loose edges go to whichever shoe is nearer.
    away = [ndimage.distance_transform_edt(~m) for m in best[1:]]
    parts = [_one(whole & (away[0] <= away[1]), whole), _one(whole & (away[0] > away[1]), whole)]
    return sorted(parts, key=lambda m: -(np.where(m)[0].max() + 20 * m.sum() / whole.sum()))  # lower in the photo is nearer


def look(photo, spot=None):
    """Finds one shoe: of a pair, the front one. spot: where the person tapped, as shares of the photo's width and height."""
    emb = sam.embed(photo)
    found = _look(photo, emb)
    if spot is None:
        return found
    tapped = _look(photo, emb, spot)
    if found.mask is None or tapped.mask is None:
        return found if tapped.mask is None else tapped
    # Many points give a cleaner outline than one, so a tap only counts when it means another shoe or a smaller part.
    same = (found.mask & tapped.mask).sum() / (found.mask | tapped.mask).sum()
    return found if same > .85 else tapped


def _look(photo, emb, spot=None):
    """Tries many points, and keeps the outline that most of them agree on."""
    spots = SPOTS if spot is None else [(float(np.clip(spot[0] + dx, 0, 1)), float(np.clip(spot[1] + dy, 0, 1))) for dx in (0, -.03, .03) for dy in (0, -.03, .03)]
    small = np.asarray(photo.convert("RGB").resize((256, 256), Image.BILINEAR)).astype(float)
    far, ratio, found = _backdrop(small), photo.width / photo.height, []
    for at in spots:
        logits, trust = sam.masks(emb, [at])
        for k in range(3):
            m = _main(logits[k] > 0, at)
            area = m.mean()
            if not .012 < area < .6:
                continue
            touch = np.r_[m[0], m[-1], m[:, 0], m[:, -1]].mean()
            ys, xs = np.where(m)
            solid = m.sum() / ((np.ptp(ys) + 1) * (np.ptp(xs) + 1))
            hull = _hull(m) & ~m
            other = (far[hull] > 45).sum() / m.sum()  # something else sits in its hollow: this is the stand or the wall
            found.append(dict(other=other, m=m, l=logits[k], t=float(trust[k]), area=area, touch=touch, solid=solid, off=(far[m] > 25).mean()))
    if not found:
        return Cut(0.0, ["no shoe found"])
    for f in found:
        same = [((f["m"] & g["m"]).sum() / (f["m"] | g["m"]).sum()) > .85 for g in found]
        f["votes"] = sum(same)
        f["rank"] = f["votes"] / len(spots) + f["t"] + .8 * min(f["area"], .25) / .25 - 4 * f["touch"] - .8 * max(0, f["solid"] - .82) / .18 + .6 * f["off"] - 3 * max(0, f["other"] - .05)
    best = max(found, key=lambda f: f["rank"])
    keep = np.where(ndimage.binary_dilation(best["m"], iterations=2), best["l"], -8)
    pair = _split(emb, best["m"], ratio)
    if pair:
        here = (int(spot[1] * 255), int(spot[0] * 255)) if spot else None
        one, other = pair[::-1] if here and pair[1][here] else pair
        near = ndimage.distance_transform_edt(~one) <= ndimage.distance_transform_edt(~other)
        keep = np.where(near & ndimage.binary_dilation(one, iterations=2), keep, -8)
    mask = np.asarray(Image.fromarray(keep.astype(np.float32)).resize(photo.size, Image.BICUBIC)) > 0
    mask = ndimage.binary_fill_holes(mask)
    ys, xs = np.where(mask)
    score, notes = 1.0, ["one of a pair"] if pair else []
    if best["touch"] > .01:
        score -= .6; notes.append("cut off by the photo's edge")
    if best["t"] < .8 and not pair:
        score -= .3; notes.append("unsure outline")
    if best["votes"] < 3:
        score -= .3; notes.append("few points agree")
    return Cut(max(score, 0.0), notes, mask, (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def alone(photo, cut, size=768, pad=.1):
    """The shoe by itself on white, centred in a square, and its outline there."""
    rgb = np.asarray(photo.convert("RGB")).astype(np.float32)
    a = ndimage.gaussian_filter(ndimage.binary_erosion(cut.mask, iterations=1).astype(np.float32), .8)[..., None]
    x0, y0, x1, y1 = cut.box
    side = int(max(x1 - x0, y1 - y0) * (1 + 2 * pad))
    left, top = (x0 + x1 - side) // 2, (y0 + y1 - side) // 2
    im = Image.fromarray((rgb * a + 255 * (1 - a)).astype(np.uint8))
    out = Image.new("RGB", (side, side), "white")
    out.paste(im, (-left, -top))
    shape = Image.new("L", (side, side))
    shape.paste(Image.fromarray(cut.mask.astype(np.uint8) * 255), (-left, -top))
    return out.resize((size, size), Image.LANCZOS), np.asarray(shape.resize((size, size), Image.BILINEAR)) > 127
