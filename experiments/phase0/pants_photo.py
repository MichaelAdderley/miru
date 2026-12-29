"""Find the pants in a product photo and flatten each leg, so any body can wear them."""
from dataclasses import dataclass, field
import numpy as np
from PIL import Image
from scipy import ndimage
import sam
from photos import BACK, DETAIL

GOOD = 0.6
PROMPTS = ([(.5, .3), (.44, .6), (.56, .6)], [(.5, .33)], [(.5, .25), (.5, .4)], [(.42, .45), (.58, .45)], [(.45, .3), (.4, .7), (.6, .7)])


@dataclass
class Cut:
    score: float
    notes: list = field(default_factory=list)
    mask: np.ndarray | None = None
    rows: tuple = ()  # waist, crotch, hem (pixels)
    edges: np.ndarray | None = None  # per row: left leg's outer and inner edge, right leg's inner and outer edge
    gap: float = 0.0  # how much of the leg length shows daylight between the legs
    ends: tuple = ()  # each leg's own hem: photos taken at an angle show one lower than the other


def _ends(e, top, low):
    tall, out = low - top, []
    for a, b in ((0, 1), (2, 3)):
        w = (e[:, b] - e[:, a])[: low + 1]
        usual = np.median(w[int(low - .1 * tall):int(low - .04 * tall)])
        out.append(int(np.where(w > .75 * usual)[0][-1]))
    return tuple(out)


def _solid(m, pts):
    lab, n = ndimage.label(ndimage.binary_opening(m))
    if not n:
        return m & False
    here = lab[int(pts[0][1] * 255), int(pts[0][0] * 255)]
    return lab == (here or np.bincount(lab[lab > 0]).argmax())


def _trace(m):
    """Rows and leg edges of a mask. Where the legs touch, the split runs down the middle."""
    ys = np.where(m.sum(1) > .02 * m.shape[1])[0]
    if len(ys) < .3 * len(m):
        return None
    top, low = ys[0], ys[-1]
    tall = low - top
    e = np.full((len(m), 4), np.nan)
    for y in range(top, low + 1):
        xs = np.where(m[y])[0]
        if not len(xs):
            continue
        e[y, 0], e[y, 3] = xs[0], xs[-1]
        jumps = np.diff(xs)
        k = jumps.argmax() if len(jumps) else 0
        mid = (xs[k] + xs[k + 1]) / 2 if len(jumps) else 0
        w = xs[-1] - xs[0]
        if y > top + .22 * tall and len(jumps) and jumps[k] > max(2, .012 * w) and .25 < (mid - xs[0]) / max(w, 1) < .75:
            e[y, 1], e[y, 2] = xs[k], xs[k + 1]
    good = ~np.isnan(e[:, 0])
    idx = np.arange(len(m))
    for c in (0, 3):
        e[:, c] = np.interp(idx, idx[good], e[good, c])
    split = ~np.isnan(e[:, 1])
    legs = split[int(top + .45 * tall):low + 1].mean()
    first = np.where(split)[0]
    crotch = top + .36 * tall
    # The gap can start low when thighs touch, so it only moves the crotch when it starts high.
    if len(first) and first[0] < top + .5 * tall and split[first[0]:first[0] + int(.08 * tall)].mean() > .7:
        crotch = first[0]
    centre = (e[:, 0] + e[:, 3]) / 2
    mid = np.where(split, (e[:, 1] + e[:, 2]) / 2, np.nan)
    if split.sum() > 8:
        known = idx[split]
        line = np.interp(idx, known, mid[split])
        up = np.clip((idx - top) / max(known[0] - top, 1), 0, 1)
        line = np.where(idx < known[0], centre * (1 - up) + mid[known[0]] * up, line)
    else:
        line = centre
    line = ndimage.gaussian_filter1d(line, max(2, tall * .01))
    e[:, 1] = np.where(split, e[:, 1], line)
    e[:, 2] = np.where(split, e[:, 2], line)
    return (int(top), int(crotch), int(low)), e, float(legs)


def _ragged(m):
    """0 for a clean outline. Higher when the edge is frayed or dotted, as when the cloth blends into the background."""
    rim = lambda a: (a & ~ndimage.binary_erosion(a)).sum()
    smooth = ndimage.gaussian_filter(m.astype(float), 3) > .5
    return rim(m) / max(rim(smooth), 1) - 1


def _judge(m, ratio):
    t = _trace(m)
    if t is None:
        return 0.0, ["no pants found"], None
    (top, crotch, low), e, legs = t
    tall, notes, score = low - top, [], 1.0
    at = lambda f: int(top + f * tall)
    width = (e[:, 3] - e[:, 0]) * ratio
    hips = np.median(width[at(.15):at(.3)])
    if low >= len(m) - 2:
        score -= .6; notes.append("hems cut off")
    if top <= 1:
        score -= .3; notes.append("waist cut off")
    if m[:, [0, 1, -2, -1]].mean() > .1:
        score -= .5; notes.append("sides cut off")
    if not .22 < hips / tall < .68:
        score -= .5; notes.append("not pants shaped")
    if width[at(.03):at(.08)].mean() > 1.15 * hips:
        score -= .4; notes.append("top too wide")
    l, r = (e[:, 1] - e[:, 0])[at(.5):at(.95)], (e[:, 3] - e[:, 2])[at(.5):at(.95)]
    even = np.minimum(l, r).sum() / max(np.maximum(l, r).sum(), 1)
    if even < .8:
        score -= min(.5, (.8 - even) * 1.6); notes.append("turned to the side")
    if legs < .1:
        score -= .5; notes.append("legs touch")  # also true of skirts, jackets and tops
    rough = _ragged(m)
    if rough > .12:
        score -= min(.5, (rough - .12) * 2); notes.append("ragged edge")
    middle = (e[:, 0] + e[:, 3])[at(.05):at(.95)] / 2 * ratio
    if legs < .1 and (np.ptp(middle) > .1 * tall or hips / tall < .27):
        score -= .4; notes.append("only one leg found")
    fill = np.mean([m[y, int(e[y, 0]):int(e[y, 3]) + 1].mean() for y in range(at(.02), at(.35))])
    if fill < .93:
        score -= .5; notes.append("holes")
    return max(score, 0.0), notes, t


def look(photo):
    emb, best = sam.embed(photo), None
    ratio = photo.width / photo.height
    for pts in PROMPTS:
        logits, trust = sam.masks(emb, pts)
        for k in range(3):
            part = _solid(logits[k] > 0, pts)
            s, notes, t = _judge(part, ratio)
            s -= max(0, .85 - float(trust[k])) * .8
            rank = s + .8 * min(part.mean(), .4)
            if t and (best is None or rank > best[0] + .01):
                best = (rank, s, notes, logits[k], part)
    if best is None:
        return Cut(0.0, ["no pants found"])
    _, s, notes, logits, part = best
    keep = np.where(ndimage.binary_dilation(part, iterations=2), logits, -8)
    mask = np.asarray(Image.fromarray(keep.astype(np.float32)).resize(photo.size, Image.BICUBIC)) > 0
    lab, n = ndimage.label(mask)
    size = np.bincount(lab.ravel()); size[0] = 0
    mask = np.isin(lab, np.where(size > .05 * size.max())[0])
    t = _trace(mask)
    if t is None:
        return Cut(0.0, ["no pants found"])
    (top, _, low), e = t[0], t[1]
    # Hands on the hips leave notches in the outer edges.
    span = int(.16 * (low - top)) | 1
    e[top:low + 1, 0] = ndimage.grey_opening(e[top:low + 1, 0], span, mode="nearest")
    e[top:low + 1, 3] = ndimage.grey_closing(e[top:low + 1, 3], span, mode="nearest")
    return Cut(s, notes, mask, t[0], e, t[2], _ends(e, top, low))


def _color(shot):
    return np.median(np.asarray(shot[0].convert("RGB"))[shot[1].mask], 0)


def choose(photos, alts, side="front", first_leads=False, look=look, color=_color):
    """Which photos show the front and the back. Returns two (photo, Cut) pairs, either of them None.

    photos: functions that load each photo, in the store's order. The person saw the first one and said which side it shows.
    """
    alts = [(a or "").lower() for a in alts]
    cuts = {}

    def shot(i):
        if i not in cuts:
            photo = photos[i]()
            cuts[i] = photo, look(photo)
        return cuts[i] if cuts[i][1].score >= GOOD else None

    others = [i for i in range(1, len(photos)) if not DETAIL.search(alts[i])]
    same = lambda lead, i: shot(i) and np.linalg.norm(color(lead) - color(shot(i))) < 45
    first = shot(0)
    if side == "back" or BACK.search(alts[0]):
        front = first and next((shot(i) for i in others if not BACK.search(alts[i]) and same(first, i)), None)
        return front, first
    if not first and not first_leads:  # with a chosen color, another photo could show a different one
        first = next((shot(i) for i in others if not BACK.search(alts[i]) and shot(i)), None)
    back = first and next((shot(i) for i in others if BACK.search(alts[i]) and same(first, i)), None)
    return first, back
