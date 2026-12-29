"""Find the shirt in a product photo, and choose the best photo of a product."""
import re
from dataclasses import dataclass, field
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage
import sam

PROMPTS = ([(.5, .42), (.5, .56)], [(.5, .45)], [(.5, .33), (.5, .45)], [(.5, .56), (.5, .68)])
GOOD = 0.55  # below this, ask the person for another photo
CLEAR = 0.9  # a plain front view, needing no comparison with other photos


# Long descriptions mention things like "back neck tape", so only clear wording counts.
BACK = re.compile(r"\b(back view|rear view|from behind)\b|^(back|rear)\b|[\s-](back|rear)$")
DETAIL = re.compile(r"\b(close-?up|detail shot)\b|^detail\b")


@dataclass
class Shot:
    score: float
    worn: bool = False
    notes: list = field(default_factory=list)
    mask: np.ndarray | None = None
    panel: np.ndarray | None = None
    cloth: np.ndarray | None = None
    contrast: float = 0.0  # colour difference between the shirt and what surrounds it


def _solid(logits, seed):
    m = ndimage.binary_opening(logits > 0)
    lab, n = ndimage.label(m)
    if not n:
        return m
    here = lab[int(seed[1] * 255), int(seed[0] * 255)]
    return ndimage.binary_fill_holes(lab == (here or np.bincount(lab[lab > 0]).argmax()))


def _shape(m, ratio):
    """How much a 256x256 mask looks like a front-on T-shirt (0 to 1). ratio = photo width / height."""
    ys, xs = np.where(m)
    if len(ys) < 1500:
        return 0.0, ["no shirt found"]
    notes, score = [], 1.0
    top, low = np.percentile(ys, [0.5, 99.5]).astype(int)
    rows = np.arange(top, low + 1)
    width = m[rows].sum(1).astype(float)
    tall = low - top
    torso = np.median(width[int(.6 * tall):int(.9 * tall)])
    axis = np.median([np.where(m[r])[0].mean() for r in rows[int(.5 * tall):int(.9 * tall)] if m[r].any()])
    flip = np.zeros_like(m)
    src = np.round(2 * axis - np.arange(256)).astype(int)
    ok = (src >= 0) & (src < 256)
    flip[:, ok] = m[:, src[ok]]
    mirror = (m & flip).sum() / (m | flip).sum()
    if mirror < .86:
        score -= min(.6, (.86 - mirror) * 2.2); notes.append("turned or lopsided")
    if m[:, [0, 1, -2, -1]].mean() > .08 or m[:2].mean() > .12 or m[-2:].mean() > .12:
        score -= .55; notes.append("cropped or close-up")
    sleeves = np.percentile(width[: int(.5 * tall)], 95) / max(torso, 1)
    if not 1.08 < sleeves < 2.4:
        score -= .25; notes.append("sleeves not visible")
    shape = torso * ratio / max(tall, 1)
    if not .5 < shape < 1.25:
        score -= .35; notes.append("not T-shirt shaped")
    return max(score, 0.0), notes


def _wearer(whole, shirt):
    """Is there a neck, head or legs beyond the shirt?"""
    ys = np.where(shirt.any(1))[0]
    if len(ys) < 20 or whole.mean() > .8:
        return False
    beyond = (whole & ~ndimage.binary_dilation(shirt, iterations=3))
    up, down = beyond[: ys[0] + len(ys) // 10].sum(), beyond[ys[-1] - len(ys) // 20:].sum()
    return bool(up + down > .04 * shirt.sum())


def look(photo):
    """Judge one photo on its own."""
    from shirt import panel
    e, best = sam.embed(photo), None
    for pts in PROMPTS:
        logits, trust = sam.masks(e, pts)
        # The third mask is the garment; the first is the whole object, person included.
        whole = _solid(logits[0], pts[0])
        for k, handicap in ((2, 0), (0, .1)):
            part = _solid(logits[k], pts[0])
            s, notes = _shape(part, photo.width / photo.height)
            s -= max(0, .85 - float(trust[k])) * .8 + handicap
            # Prints can be shirt-shaped too, so between similar scores the larger outline wins.
            rank = s + .5 * min(part.mean(), .4)
            if best is None or rank > best[0] + .02:
                best = (rank, s, notes, logits[k], part, _wearer(whole, part))
    _, s, notes, logits, part, worn = best
    if s <= 0:
        return Shot(0.0, notes=notes)
    keep = np.where(ndimage.binary_dilation(part, iterations=2), logits, -8)
    big = Image.fromarray(np.where(part, np.maximum(keep, 1), keep).astype(np.float32)).resize(photo.size, Image.BICUBIC)
    mask = ndimage.binary_fill_holes(np.asarray(big) > 0)
    shot = Shot(s, worn, notes, mask)
    try:
        shot.panel, shot.cloth = panel(photo, mask)
    except ValueError:
        return Shot(0.0, notes=["broken outline"])
    small = np.asarray(photo.convert("RGB").resize((256, 256))).astype(float)
    ring = ndimage.binary_dilation(part, iterations=14) & ~ndimage.binary_dilation(part, iterations=4)
    shot.contrast = float(np.linalg.norm(np.median(small[ring], 0) - shot.cloth))
    return shot


def _print(shot):
    """Where the chest differs from the plain cloth, as a small blurred map."""
    im = Image.fromarray(shot.panel).crop((400, 100, 624, 700)).filter(ImageFilter.GaussianBlur(10)).resize((28, 75))
    d = np.linalg.norm(np.asarray(im).astype(float) - shot.cloth, axis=2)
    return np.maximum(d - 14, 0)


def _same_side(a, b):
    """Does b show the same side and colour of the shirt as a?"""
    if np.linalg.norm(a.cloth.astype(float) - b.cloth) > 75:
        return False
    pa, pb = _print(a), _print(b)
    if max(pa.mean(), pb.mean()) < 4:
        return True  # plain both times: front or back makes no difference
    if min(pa.mean(), pb.mean()) < .3 * max(pa.mean(), pb.mean()):
        return False
    pa, pb = (ndimage.gaussian_filter(x, 3) for x in (pa, pb))
    return np.corrcoef(pa.ravel(), pb.ravel())[0, 1] > .35


def choose(photos, alts=None, first_leads=False):
    """Pick the best front photo. photos are in the store's order.

    first_leads: the first photo is known to show the chosen colour.
    Returns (index or None, all shots).
    """
    shots = [look(p) for p in photos]
    for i, s in enumerate(shots):
        alt = ((alts or [""] * len(shots))[i] or "").lower()
        if len(shots) > 1 and (BACK.search(alt) or DETAIL.search(alt)):
            s.score -= .5; s.notes.append("described as back or detail")
        if s.worn:
            s.score -= .08; s.notes.append("worn")
    usable = [s for s in shots if s.score >= GOOD]
    if not usable:
        return None, shots
    # Surrounded by its own colour, while another photo of that colour is not: a print seen close up.
    alike = lambda a, b: np.linalg.norm(a.cloth.astype(float) - b.cloth) < 45
    for s in usable:
        if s.contrast < 25 and any(o.contrast > 40 and alike(s, o) for o in usable):
            s.score -= .5; s.notes.append("close-up of the print")
    usable = [s for s in usable if s.score >= GOOD]
    # Stores show the front before the back. The first photo of the most common colour leads.
    lead = shots[0] if first_leads and shots[0] is usable[0] else max(usable, key=lambda s: sum(alike(s, o) for o in usable))
    for i, s in enumerate(shots):
        if s.score >= GOOD and s is not lead and not _same_side(lead, s):
            s.score -= .5; s.notes.append("other side or colour")
        s.score -= .01 * i
    return max(range(len(shots)), key=lambda i: shots[i].score), shots
