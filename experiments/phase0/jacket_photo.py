"""Find the jacket in a product photo: its outline, sleeves, front edges and collar."""
from dataclasses import dataclass, field
import numpy as np
from PIL import Image
from scipy import ndimage
import pants_photo
import sam
from pants_photo import _ragged

GOOD = 0.6
SIZE = 512  # outlines are traced at this size, whatever the photo's own
HEAD, FEET = (.5, .06), (.5, .97)
PROMPTS = (([(.42, .5), (.58, .5)], None), ([(.3, .45), (.7, .45)], None), ([(.27, .55), (.73, .55)], None),
           ([(.36, .42), (.64, .42), HEAD], [1, 1, 0]), ([(.36, .42), (.64, .42), HEAD, FEET], [1, 1, 0, 0]),
           ([(.3, .5), (.7, .5), HEAD, FEET], [1, 1, 0, 0]), ([(.2, .6), (.42, .45), (.58, .45), (.8, .6), HEAD], [1, 1, 1, 1, 0]), ([(.42, .4), (.58, .4), (.5, .2)], [1, 1, 0]))


@dataclass
class Cut:
    score: float
    notes: list = field(default_factory=list)
    mask: np.ndarray | None = None  # SIZE x SIZE, without a shirt that shows in the opening
    rows: dict = field(default_factory=dict)  # collar, shoulder, armpit, hem (row numbers)
    outer: np.ndarray | None = None  # per row and side: the outline
    seam: np.ndarray | None = None  # per row and side: where the sleeve meets the body
    inner: np.ndarray | None = None  # per row and side: the front edge
    cuff: tuple = ()  # per side: last row of the sleeve
    middle: np.ndarray | None = None  # per row: where the two fronts meet
    worn_open: bool = False
    whole: np.ndarray | None = None  # the mask with its opening filled in


def _big(logits):
    return np.asarray(Image.fromarray(logits.astype(np.float32)).resize((SIZE, SIZE), Image.BICUBIC))


def _main(m):
    """Drops specks. Two fronts that don't touch both stay."""
    lab, n = ndimage.label(ndimage.binary_opening(m, iterations=2))
    if not n:
        return m & False
    size = np.bincount(lab.ravel()); size[0] = 0
    return np.isin(lab, np.where(size > .12 * size.max())[0])


def _outline(m):
    ys = np.where(m.sum(1) > .02 * SIZE)[0]
    if len(ys) < .25 * SIZE:
        return None
    top, low = ys[0], ys[-1]
    e = np.full((SIZE, 2), np.nan)
    for y in range(top, low + 1):
        xs = np.where(m[y])[0]
        if len(xs):
            e[y] = xs[0], xs[-1]
    good, idx = ~np.isnan(e[:, 0]), np.arange(SIZE)
    for k in (0, 1):
        e[:, k] = np.interp(idx, idx[good], e[good, k])
    return int(top), int(low), e


def _neck(rows):
    """Length of a thin start, such as a hanger's hook or the neck of a dress form. rows: widths as a share of the usual width."""
    return (rows < .24).sum() / max(len(rows), 1) if len(rows) else 0.0


def _judge(m, ratio):
    """How much a mask looks like a whole jacket from the front."""
    o = _outline(m)
    if o is None:
        return 0.0, ["no jacket found"]
    top, low, e = o
    tall, notes, score = low - top, [], 1.0
    at = lambda f: int(top + f * tall)
    width = (e[:, 1] - e[:, 0]) * ratio
    usual = np.percentile(width[at(.25):at(.8)], 80)
    if m[:, [0, 1, -2, -1]].mean() > .08:
        score -= .5; notes.append("sides cut off")
    if m[-2:].mean() > .1:
        score -= .5; notes.append("bottom cut off")
    if m[:2].mean() > .05:
        score -= .3; notes.append("top cut off")
    if not .38 < usual / tall < 1.5:
        score -= .5; notes.append("not jacket shaped")
    # A head makes a long narrow top, and a dress form's neck a thin one. A hood is wider, and shorter.
    rows = width[top:at(.4)] / usual
    head = (rows < .42).sum() / usual
    if _neck(rows) > .05:
        score -= .2; notes.append("neck of the form included")
    if head > .33:
        score -= min(.6, (head - .33) * 3); notes.append("head or neck included")
    if width[top + 2:at(.05)].mean() > .6 * usual:
        score -= .5; notes.append("no collar found")
    x = np.arange(SIZE)
    axis = np.median(e[at(.3):at(.9)].mean(1))
    src = np.round(2 * axis - x).astype(int)
    ok = (src >= 0) & (src < SIZE)
    flip = np.zeros_like(m); flip[:, ok] = m[:, src[ok]]
    even = (m & flip).sum() / max((m | flip).sum(), 1)
    if even < .8:
        score -= min(.6, (.8 - even) * 2); notes.append("lopsided")
    rough = _ragged(m)
    if rough > .15:
        score -= min(.5, (rough - .15) * 1.5); notes.append("ragged edge")
    # Holes away from the front opening mean that pieces are missing.
    solid = ndimage.binary_fill_holes(ndimage.binary_closing(m, iterations=6))
    away = abs(x[None] - axis) > .17 * usual / ratio
    lost = ((solid & ~m) & away).sum() / m.sum()
    if lost > .02:
        score -= min(.5, (lost - .02) * 6); notes.append("holes")
    return max(score, 0.0), notes


def _seam(grey, m, outer, top, armpit, cuff, side, wide):
    """The crease between sleeve and body, from armpit to cuff: background where it shows, otherwise the darkest line near the usual place."""
    rows = np.arange(armpit, cuff + 1)
    inward = 1 if side == 0 else -1
    # Across very different jackets, the body is about .64 of the width with sleeves.
    axis = np.median(outer[rows].mean(1))
    usual = axis - inward * .32 * wide
    usual = np.clip(usual, *((outer[rows, side] + .09 * wide, np.inf) if side == 0 else (-np.inf, outer[rows, side] - .09 * wide)))
    reach = int(.1 * wide)
    off = np.arange(-reach, reach + 1)
    X = np.clip(np.round(usual[:, None] + off[None]).astype(int), 0, SIZE - 1)
    dark = grey - ndimage.gaussian_filter(grey, (0, .035 * wide))
    span = np.percentile(abs(dark[m]), 90) + 4
    cost = np.clip(dark[rows[:, None], X] / span, -1, 1) + 1.6 * (off[None] / reach) ** 2
    cost = np.where(m[rows[:, None], X], cost, -4)
    total, back = cost.copy(), np.zeros(cost.shape, int)
    for i in range(1, len(rows)):
        prev = np.stack([np.roll(total[i - 1], s) + .15 * abs(s) for s in (-2, -1, 0, 1, 2)])
        prev[0, -2:] = prev[1, -1:] = prev[3, :1] = prev[4, :2] = 99
        k = prev.argmin(0)
        total[i] += prev.min(0); back[i] = k - 2
    j = int(total[-1].argmin())
    path = np.zeros(len(rows))
    for i in range(len(rows) - 1, -1, -1):
        path[i] = X[i, j]
        j = int(np.clip(j - back[i, j], 0, len(off) - 1)) if i else j
    return ndimage.gaussian_filter1d(path, 5)


def _trace(cut, photo, m, whole):
    """Fills in the measurements that the 3D jacket needs."""
    top, low, _ = _outline(whole)
    outer = _outline(whole)[2]
    tall = low - top
    grey = np.asarray(photo.convert("L").resize((SIZE, SIZE), Image.LANCZOS)).astype(float)
    outer = np.stack([ndimage.gaussian_filter1d(outer[:, k], 1.5) for k in (0, 1)], 1)
    width = outer[:, 1] - outer[:, 0]
    arms = np.percentile(width[top:low + 1], 92)
    # The shoulder: where the outline stops running outwards and turns down along the sleeve.
    first = top + np.argmax(width[top:low + 1] > .62 * arms)
    shoulder = int(first)
    # Cuffs: a sudden loss of width, or the end of the jacket.
    cuffs = []
    for k in (0, 1):
        x = outer[:, k] * (1 if k else -1)
        start = int(shoulder + .42 * tall * min(1, 1.1 * arms / tall))
        fall = x[:-6] - x[6:]
        fall[:start] = 0; fall[int(low - .05 * tall):] = 0
        y = int(np.argmax(fall > max(.6 * fall.max(), .05 * arms))) if fall.max() > .05 * arms else low
        y = y + int(fall[y:y + 9].argmax()) if y < low else low
        cuffs.append(min(y + 3, low))
    # Sleeves are never much longer than the jacket is wide. On a wide coat the cuff can hide in the outline, so look for a smaller step.
    ratio = photo.height / photo.width
    longest = shoulder + 1.62 * arms / ratio
    if min(cuffs) > longest:
        near = np.arange(int(shoulder + .95 * arms / ratio), int(min(longest, low - 8)))
        step = sum((outer[near, k] - outer[near + 6, k]) * (1 if k else -1) for k in (0, 1))
        cuffs = [int(near[step.argmax()]) + 3 if step.max() > .02 * arms else int(shoulder + 1.3 * arms / ratio)] * 2
    if abs(cuffs[0] - cuffs[1]) > .12 * tall:  # one side was missed
        cuffs = [max(cuffs)] * 2 if min(cuffs) < shoulder + .45 * tall else [min(cuffs)] * 2
    arm = np.mean(cuffs) - shoulder
    armpit = int(shoulder + .27 * arm)
    seam = np.zeros((SIZE, 2))
    for k in (0, 1):
        path = _seam(grey, whole, outer, top, armpit, cuffs[k], k, arms)
        seam[armpit:cuffs[k] + 1, k] = path
        seam[cuffs[k] + 1:, k] = outer[cuffs[k] + 1:, k]
        # Over the shoulder the armhole runs almost straight up.
        inward = 1 if k == 0 else -1
        up = np.arange(0, armpit)
        seam[up, k] = path[0] - inward * .012 * arms * np.sin(np.clip((armpit - up) / max(armpit - shoulder, 1), 0, 1) * np.pi)
    # The jacket's own hem: below short cuffs it is the outline, beside long ones it is the lowest cloth between the seams.
    between = np.array([whole[y, int(seam[y].min()):int(seam[y].max()) + 1].mean() if seam[y, 1] > seam[y, 0] else 0 for y in range(SIZE)])
    # It ends at the first real break, so a stand or a pair of legs below is not included.
    past = ndimage.binary_closing(np.pad(between > .5, 6), iterations=3)[6:-6]
    hem = int(armpit + np.argmin(np.r_[past[armpit:], False])) - 1
    hem = max(hem, armpit + int(.2 * tall))
    inner = np.zeros((SIZE, 2))
    mid = (seam[armpit:hem, 0] + seam[armpit:hem, 1]) / 2
    inner[:] = np.median(mid)
    gap = np.zeros(SIZE)
    for y in range(top, hem + 1):
        a, b = seam[y]
        a, b = max(a, outer[y, 0]), min(b, outer[y, 1])
        lo, hi = int(a + .12 * (b - a)), int(b - .12 * (b - a))
        if hi - lo < 4:
            continue
        lab, n = ndimage.label(~m[y, lo:hi])
        if not n:
            continue
        size = np.bincount(lab)[1:]
        # The opening is the widest gap near the middle.
        c = [np.where(lab == i + 1)[0].mean() + lo for i in range(n)]
        s = size - .8 * abs(np.array(c) - (a + b) / 2)
        i = int(s.argmax())
        if size[i] > .02 * (b - a) and s[i] > -.2 * (b - a):
            xs = np.where(lab == i + 1)[0] + lo
            inner[y], gap[y] = (xs[0], xs[-1]), size[i]
    wide_open = gap > .05 * arms  # a zip is not an opening
    cut.worn_open = bool(wide_open[armpit:hem].mean() > .75 and gap[int(hem - .12 * (hem - armpit)):hem].mean() > .06 * arms)
    if not cut.worn_open:
        # Only a neckline that starts at the top, and rounded fronts that start at the hem, are openings. Tags, hands and pockets are not.
        axis = np.convolve(np.pad(seam.mean(1)[armpit:hem], 20, mode="edge"), np.ones(41) / 41, "valid")
        axis = np.interp(np.arange(SIZE), np.arange(armpit, hem), axis[:hem - armpit])
        at, valid, shift = inner.mean(1), np.zeros(SIZE, bool), 0.0
        start = np.where(wide_open[top:shoulder + int(.1 * tall)])[0]
        if len(start):
            y = first = top + start[0]
            while y < hem and wide_open[y:y + 5].any():
                y += 1
            shift = float(np.clip(np.median(at[max(first, y - 12):y] - axis[max(first, y - 12):y]), -.22 * arms, .22 * arms))
            if y - first < .1 * tall:
                shift = 0.0  # just the inside of a collar
            valid[first:y] = True
        y = hem
        while y > armpit and wide_open[y - 5:y + 1].any() and abs(at[y] - axis[y] - shift) < .12 * arms:
            y -= 1
        valid[y + 1:hem + 1] = hem - y > .03 * tall
        valid &= wide_open
        line = axis + shift
        m = m.copy()
        # Filled in around the middle only. Daylight between sleeve and body stays out.
        x = np.arange(SIZE)[None]
        core = abs(x - axis[:, None]) < .32 * np.maximum(seam[:, 1] - seam[:, 0], 1)[:, None]
        m |= whole & core & ~valid[:, None]
        known = np.where(valid)[0]
        if len(known):
            low_v = known[known < (top + hem) / 2]
            anchors = np.unique(np.r_[known, [k for k in (low_v[-1] + int(.08 * tall) if len(low_v) else top, known[known >= (top + hem) / 2].min(initial=SIZE - 1) - int(.08 * tall))
                                             if 0 <= k < SIZE and not valid[k]]].astype(int))
            line = np.interp(np.arange(SIZE), anchors, np.where(valid, at, line)[anchors])
        inner = np.where(valid[:, None], inner, line[:, None])
    cut.mask, cut.whole, cut.outer, cut.seam, cut.inner, cut.cuff = m, whole, outer, seam, inner, tuple(cuffs)
    cut.middle = ndimage.gaussian_filter1d(inner.mean(1), 6)
    cut.rows = dict(collar=top, shoulder=shoulder, armpit=armpit, hem=hem)
    return cut


def _sleeves(cut, ratio):
    """Whether it has long sleeves, and opens from the neck. T-shirts, dresses and pants don't."""
    k, arm = np.arange(2), np.mean(cut.cuff) - cut.rows["shoulder"]
    end = np.array(cut.cuff) - 8
    width = np.percentile((cut.outer[:, 1] - cut.outer[:, 0])[cut.rows["collar"]:cut.rows["hem"]], 92) * ratio
    if arm < .55 * width or abs(cut.seam[end, k] - cut.outer[end, k]).mean() * ratio < .05 * arm:
        return False
    top, hem = cut.rows["collar"], cut.rows["hem"]
    gap = (cut.inner[:, 1] - cut.inner[:, 0])[top:top + int(.3 * (hem - top))] * ratio
    return not cut.worn_open or (gap > .03 * width).mean() > .3


def look(photo):
    emb, ratio = sam.embed(photo), photo.width / photo.height
    found = []
    for pts, labels in PROMPTS:
        logits, trust = sam.masks(emb, pts, labels)
        for k in range(3):
            big = _big(logits[k])
            m = _main(big > 0)
            if m.sum() < .04 * m.size:
                continue
            s, notes = _judge(m, ratio)
            s -= max(0, .85 - float(trust[k])) * .8
            found.append((s + .8 * min(m.mean(), .5), s, notes, m))
    if not found:
        return Cut(0.0, ["no jacket found"])
    rank, s, notes, m = max(found, key=lambda f: f[0])
    # Hanger hooks and the thin neck of a dress form are not part of it.
    top, _, e = _outline(m)
    wide = e[:, 1] - e[:, 0]
    thin = int(np.argmax(wide[top:] > .24 * np.percentile(wide[top:], 80)))
    if thin > .05 * np.percentile(wide, 80):
        m[:top + thin] = False
    whole = ndimage.binary_fill_holes(ndimage.binary_closing(np.pad(m, 20), iterations=9)[20:-20, 20:-20] | m)
    cut = _trace(Cut(max(s, 0.0), notes), photo, m, whole)
    if not _sleeves(cut, ratio):
        cut.score = min(cut.score, .4)
        notes.append("no long sleeves")
    return cut


def _color(shot):
    return np.median(np.asarray(shot[0].convert("RGB").resize((SIZE, SIZE)))[shot[1].whole], 0)


def choose(photos, alts, side="front", first_leads=False):
    """Which photos show the front and the back of a jacket. Works the same as for pants."""
    return pants_photo.choose(photos, alts, side, first_leads, look, _color)
