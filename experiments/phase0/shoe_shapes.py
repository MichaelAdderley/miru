"""Ten standard shoes, modelled from formulas. A left shoe: x across (+ is the outside of the foot), y up from the ground, z from heel (0) to toe. cm."""
import re
import sys
from functools import cache
from pathlib import Path

import numpy as np
import trimesh

sys.path.append(str(Path(__file__).parent / ".tools/triposg/site"))  # extra packages only the shoe test needs
from skimage import measure  # noqa: E402

LONG = 28.0
PARTS = ("upper", "sole", "laces", "lining", "footbed")
KINDS = {
    # heel: height under the heel. front: sole under the ball. grow: how far the sole sticks out. collar: opening height at heel, side, front (above the footbed).
    "sneaker": dict(heel=3.0, front=2.2, grow=.45, collar=(7.5, 6.0, 9.5), mouth=.56, laces=5, toe=2.3, block="full", thick=.45),
    "hightop": dict(heel=2.8, front=2.2, grow=.4, collar=(14, 13.5, 15), mouth=.58, laces=7, toe=2.3, block="full", thick=.45),
    "laceup": dict(heel=2.6, front=.9, grow=.45, collar=(6.6, 5.2, 8.6), mouth=.52, laces=4, toe=1.8, block="block", thick=.3),
    "loafer": dict(heel=2.4, front=.8, grow=.4, collar=(6.2, 4.8, 6.4), mouth=.60, laces=0, toe=1.9, block="block", thick=.3, saddle=True),
    "flat": dict(heel=1.2, front=.6, grow=.05, collar=(5.4, 3.4, 2.2), mouth=.80, laces=0, toe=1.8, block="block", thick=.22),
    "heel": dict(heel=8.0, front=.6, grow=.05, collar=(5.6, 3.6, 2.2), mouth=.80, laces=0, toe=1.4, block="slim", thick=.22),
    "boot": dict(heel=3.4, front=1.4, grow=.35, collar=(15, 15, 15), mouth=.5, laces=0, toe=1.9, block="block", thick=.35),
    "tallboot": dict(heel=3.4, front=1.2, grow=.3, collar=(37, 37, 37), mouth=.5, laces=0, toe=1.9, block="block", thick=.35),
    "slide": dict(heel=2.6, front=2.0, grow=.5, collar=None, mouth=0, laces=0, toe=2.4, block="full", thick=.4, bands=[(.50, .76)]),
    "sandal": dict(heel=2.6, front=1.4, grow=.35, collar=None, mouth=0, laces=0, toe=2.2, block="full", thick=.3, bands=[(.68, .75), (.52, .59)], ankle=True),
}
NAMES = (  # first match wins
    ("tallboot", r"knee|tall|riding|over-the-knee|mid-calf|cowboy|western boot|buckaroo|stretch-shaft|rain boot|wellington"),
    ("heel", r"pump|stiletto|kitten|slingback heel|high.?heel|heeled (mule|sandal)|pointed slingback"),
    ("hightop", r"high.?top|skate high|basketball|boxing|wrestling"),
    ("boot", r"boot|chukka|jodhpur|packer"),
    ("slide", r"slide|flip.?flop|thong|toe.?post|mule|slipper|clog|footbed"),
    ("sandal", r"sandal|espadrille.*lace|cage|toe-loop"),
    ("loafer", r"loafer|moccasin|driving|slip.?on|espadrille|boat|belgian|opera"),
    ("flat", r"flat|ballet|mary.?jane|slingback|t-bar"),
    ("laceup", r"oxford|derb|monk|brogue|wingtip|creeper|lace-up shoe|school"),
    ("sneaker", r""),
)


def guess(name):
    return next(k for k, p in NAMES if re.search(p, name.lower()))


def _curve(z, *points):
    x, y = np.array(points).T
    from scipy.interpolate import PchipInterpolator
    return PchipInterpolator(x, y)(np.clip(z, x[0], x[-1]))


def _last(X, Y, u, grow, k):
    """Inside of the shoe: below 0 inside, about in cm. Y is measured from the footbed. u runs from heel 0 to toe 1."""
    u = .5 + (u - .5) / (1 + 2 * grow / LONG)
    out = np.maximum(-u, u - 1) * LONG
    v = np.clip(u, 0, 1)
    round_heel, round_toe = np.sqrt(np.clip(1 - (1 - np.clip(v / .13, 0, 1)) ** 2, 0, 1)), np.clip((1 - v) / .24, 0, 1)
    wide = _curve(v, (0, 3.1), (.15, 3.4), (.4, 3.5), (.68, 4.75), (.85, 4.5), (1, 4.0)) * round_heel * (1 - (1 - round_toe) ** k["toe"]) ** (1 / k["toe"])
    high = _curve(v, (0, 9.5), (.25, 9.5), (.42, 9.0), (.55, 7.0), (.7, 5.2), (.85, 4.3), (1, 3.2))
    mid = _curve(v, (0, 0), (.35, .1), (.68, .35), (1, -.5))
    high = high * np.maximum(1 - (1 - np.clip((1 - v) / .13, 0, 1)) ** 2.2, .02) ** (1 / 2.6)
    wide, high = np.maximum(wide + grow, .05), high + grow
    n = 2.5
    foot = ((np.abs(X - mid) / wide) ** n + (np.abs(Y - high * .32) / np.where(Y > high * .32, high * .68, high * .32 + grow)) ** n) ** (1 / n) - 1
    size = np.minimum(wide, high * .6)
    foot = foot * np.where(foot > 0, np.maximum(size, 1.5), size)
    foot = np.maximum(foot, out)
    # The leg above the ankle.
    up = np.clip((Y - 9) / 26, 0, 1)
    rx, rz = 3.7 + 1.9 * up + grow, 4.6 + 1.7 * up + grow
    leg = (np.hypot(X / rx, ((u - .225 - .01 * up) * LONG) / rz) - 1) * np.minimum(rx, rz)
    leg = np.maximum(leg, 5 - Y)
    h = np.clip(.5 + .5 * (leg - foot) / 2.2, 0, 1)
    return leg * (1 - h) + foot * h - 2.2 * h * (1 - h)


def _outline(X, u, grow, k):
    """The sole seen from above."""
    u = .5 + (u - .5) / (1 + 2 * np.maximum(grow, 0) / LONG)
    v = np.clip(u, 0, 1)
    out = np.maximum(-u, u - 1) * LONG
    round_heel, round_toe = np.sqrt(np.clip(1 - (1 - np.clip(v / .13, 0, 1)) ** 2, 0, 1)), np.clip((1 - v) / .24, 0, 1)
    wide = _curve(v, (0, 3.1), (.15, 3.35), (.42, 3.1), (.68, 4.75), (.85, 4.5), (1, 4.0)) * round_heel * (1 - (1 - round_toe) ** k["toe"]) ** (1 / k["toe"])
    mid = _curve(v, (0, 0), (.35, .1), (.68, .35), (1, -.5))
    return np.maximum(np.abs(X - mid) - np.maximum(wide + grow, .02), out - grow)


@cache
def shape(kind, step=.17):
    """The shoe and, for each point of it, which part it belongs to."""
    k = KINDS[kind]
    top = (k["collar"][0] if k["collar"] else 9) + k["heel"] + 2
    xs, ys, zs = np.arange(-7, 7, step), np.arange(-.4, max(top, 12), step), np.arange(-1.6, LONG + 1.6, step)
    X, Yg, Z = np.meshgrid(xs, ys, zs, indexing="ij")
    grow_ends = 1 + 2 * .3 / LONG
    u = (Z / LONG - .5) * grow_ends + .5
    v = np.clip(u, 0, 1)
    slope = 1 - (lambda q: q * q * (3 - 2 * q))(np.clip((v - .17) / .48, 0, 1))
    bed = k["front"] + (k["heel"] - k["front"]) * slope + 1.0 * np.clip((v - .78) / .22, 0, 1) ** 2  # toes tip up a little
    Y = Yg - bed
    inner, outer = _last(X, Y, u, 0, k), _last(X, Y, u, k["thick"], k)
    shell = np.maximum(outer, -inner)
    shell = np.maximum(shell, -Y - .05)
    far = np.full_like(X, 9.0)
    parts = {}
    if k["collar"]:
        back, side, front = k["collar"]
        m = k["mouth"]
        rim = _curve(v, (0, back), (.10, back - .3 * (back - side)), (.24, side), (m * .75, side + .35 * (front - side)), (m, front), (1, 60 if front > 4 else 12))
        if back > 12:
            rim = np.where(v < m + .1, _curve(v, (0, back), (.24, side), (m, front), (1, front)), 60)
        if front <= 4:  # low-cut shoes: the opening is an oval seen from above
            oval = np.hypot(X / 3.0, (u - .40) / .38) - 1
            cut = np.maximum(np.minimum(-oval * 2.4, 9), 0 * X)
            open_ = np.minimum(oval * 2.6, 0) * -1
            shell = np.maximum(shell, np.where(oval < 0, Y - (side - 1.4), Y - rim))
        else:
            shell = np.maximum(shell, Y - rim)
        if k["laces"]:  # the slot over the tongue
            throat = np.maximum(np.abs(X - .1) - 1.0, np.maximum(m * .62 - v, v - (m + .16)) * LONG)
            tongue = np.maximum(np.maximum(_last(X, Y, u, k["thick"] * .95, k), -inner), np.maximum(np.abs(X - .1) - 2.6, np.maximum(.2 - v, v - (m + .2)) * LONG))
            tongue = np.maximum(np.maximum(tongue, Y - front - 1.2), 3 - Y)
            shell = np.maximum(shell, -np.maximum(throat, -(Y - 3)))
            parts["lining"] = tongue
            rows = []
            line = np.linspace(m + .12, m * .70, k["laces"])
            for uu in line:
                lift = np.abs(outer - .02)
                rows.append(np.hypot(lift, (v - uu - .008 * np.abs(X)) * LONG) - .24)
            parts["laces"] = np.maximum(np.minimum.reduce(rows), np.maximum(np.abs(X - .1) - 1.9, 3 - Y))
        if k.get("saddle"):
            strap = np.maximum(np.maximum(_last(X, Y, u, k["thick"] + .16, k), -inner), np.abs(v - .66) * LONG - 1.5)
            shell = np.minimum(shell, np.maximum(strap, .2 - Y))
        parts["upper"] = shell
    else:
        bands = np.minimum.reduce([np.maximum(shell, np.maximum(a - v, v - b) * LONG) for a, b in k["bands"]])
        if k.get("ankle"):
            ring = np.maximum(shell, np.maximum(np.abs(Y - 7.2 - 1.2 * (v - .2) * 4) - .6, v - .45))
            post = np.maximum(shell, np.maximum(np.abs(v - .13) * LONG - .7, np.maximum(Y - 7.2, -np.abs(X) + .8)))
            bands = np.minimum(bands, np.minimum(ring, post))
        parts["upper"] = bands
    plan = _outline(X, u, k["grow"], k)
    under = {"full": -Yg, "block": np.maximum(bed - (k["front"] + .25) - Yg, -Yg), "slim": np.maximum(bed - .9 - Yg, -Yg)}[k["block"]]
    sole = np.maximum(np.maximum(plan, Y - (.35 if k["block"] == "full" else 0)), under)
    if k["collar"]:
        sole = np.maximum(sole, -np.maximum(inner, -Y))
        sole = np.minimum(sole, np.maximum(np.maximum(plan, np.abs(Y) - .3), -np.maximum(inner, .02 - Y)))  # welt
    if k["block"] != "full":
        slim = k["block"] == "slim"
        down = np.clip(1 - Yg / k["heel"], 0, 1)
        shrink = .25 * down
        end = .20 - .02 * down
        if slim:  # tapers to a small tip under the back of the heel
            size = .75 + 2.1 * (1 - down) ** 2.4
            plan = np.hypot(X, (u - .085 - .03 * (1 - down) ** 2) * LONG) - size
            plan = np.maximum(plan, _outline(X, u, k["grow"], k))
        else:
            plan = np.maximum(_outline(X, u, k["grow"] - shrink, k), (v - end) * LONG)
        block = np.maximum(plan, np.maximum(-Yg, Y + .05))
        sole = np.minimum(sole, block)
    parts["sole"] = sole
    parts["footbed"] = np.maximum(np.maximum(_outline(X, u, k["grow"] - .5 if not k["collar"] else -.3, k), Y - (.42 if k["block"] == "full" and not k["collar"] else .08)), -.3 - Y)
    names = [p for p in PARTS if p in parts]
    field = np.stack([parts[p] for p in names])
    whole = field.min(0)
    vert, faces, _, _ = measure.marching_cubes(whole, 0, spacing=(step,) * 3)
    which = np.stack([_at(f, vert / step) for f in field]).argmin(0)
    if k["collar"]:  # the inside of the upper is lining
        i, o = _at(inner, vert / step), _at(outer, vert / step)
        label = np.array([PARTS.index(n) for n in names])[which]
        label[(label == 0) & (np.abs(i) < np.abs(o) * .7)] = PARTS.index("lining")
        label[(label == PARTS.index("footbed")) & (i > -.12) & (o > -k["thick"] * .6)] = PARTS.index("sole")
        label[(label == PARTS.index("sole")) & (i < .2) & (o < -k["thick"] * .5) & (_at(Y, vert / step) > -.25)] = PARTS.index("footbed")
    else:
        label = np.array([PARTS.index(n) for n in names])[which]
    vert = vert + [xs[0], ys[0], zs[0]]
    mesh = trimesh.Trimesh(vert, faces[:, ::-1], process=False)
    if mesh.volume < 0:
        mesh.invert()
    trimesh.smoothing.filter_taubin(mesh, iterations=24)
    return np.asarray(mesh.vertices), np.asarray(mesh.faces), label


def _at(field, where):
    from scipy import ndimage
    return ndimage.map_coordinates(field, where.T, order=1, mode="nearest")
