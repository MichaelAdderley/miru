"""The 3D work: measurements -> avatar, and product photos -> a shirt, pants, a jacket or shoes shaped for that avatar, as a separate layer."""
import io, sys, threading, traceback, urllib.request
from concurrent.futures import ThreadPoolExecutor
from functools import cache, partial
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "experiments/phase0"))
import numpy as np
import torch
from PIL import Image, ImageOps, UnidentifiedImageError

import jacket_photo
import pants_photo
import shoe
import shoe_photo
from body import Body, KEYS, N_ID, SCALES
from jacket import JacketTemplate, artwork_of, jacket_pieces
from outfit import pants_pieces
from pants import PantsTemplate, back_of, panel, widths
from photos import CLEAR, choose, look
from report import Rejected
from shirt import TEX, ShirtTemplate, artwork, export_bytes, mannequin, textured_shirt, wrap

GLB = "model/gltf-binary"
SURE = 0.75  # a lone photo has nothing to be compared with; landscapes reach 0.55, real shirts 0.9
MAX_PHOTO = 15 * 1024 * 1024
MAX_MISMATCH = 0.05  # further off than this, the numbers can't belong to one body
LENGTHS = {"full": 1.0, "cropped": 0.75}  # how far pants reach from crotch to ankle
PLAIN = np.array([134, 118, 109], np.uint8)  # the avatar's own shirt, before trying anything on
_one_at_a_time = threading.Lock()


@cache
def _tools():
    body = Body()
    with torch.no_grad():
        v, s = body.forward(torch.zeros(1, N_ID), torch.zeros(1, len(SCALES)))
    return body, ShirtTemplate(body, v[0].numpy(), s), v[0].numpy(), s


@cache
def _pants(length):
    body, _, neutral, state = _tools()
    return PantsTemplate(body, neutral, state, LENGTHS[length])


@cache
def _jacket():
    body, _, neutral, state = _tools()
    return JacketTemplate(body, neutral, state)


def _shapes(shape):
    """The body's skin, the shirt around it and the body's joints, for a saved body."""
    body, template, *_ = _tools()
    with torch.no_grad():
        v, s = body.forward(torch.tensor([shape[:N_ID]], dtype=torch.float32), torch.tensor([shape[N_ID:]], dtype=torch.float32))
    skin = v[0].numpy()
    low = skin[:, 1].min()
    skin[:, 1] -= low
    return template, skin, template.build(skin), s[0, :, :3].numpy() - [0, low, 0]


def _layer(shape, front, cloth):
    template, _, shirt, _ = _shapes(shape)
    return export_bytes(shirt=textured_shirt(template, shirt, front, cloth)), GLB, {}


def _pants_layer(shape, front, back, legs, length):
    """Pants for a saved body. The file also holds the shapes that a shirt and the body take with them on."""
    template, skin, *_ = _shapes(shape)
    notes = {"legs": [round(float(x), 4) for x in legs], "length": length}  # for reshaping them later
    return export_bytes(**pants_pieces(template, _pants(length), skin, legs, front, back, notes)), GLB, {}


def _jacket_layer(shape, art, notes):
    """A jacket for a saved body, both closed and open. Its notes tell the app how to fit everything else inside it."""
    template, skin, _, joints = _shapes(shape)
    return export_bytes(**jacket_pieces(_jacket(), template, _pants("full"), skin, joints, art, notes)), GLB, {}


def _shoe_layer(shape, kind, colors, photo):
    """Shoes for a saved body: a standard shape, and the one made from the photo if there is one. Each comes with the legs that go in it."""
    feet = shoe.Feet(_tools()[0], torch.tensor([shape[:N_ID]], dtype=torch.float32), torch.tensor([shape[N_ID:]], dtype=torch.float32))
    return export_bytes(**shoe.both(feet, kind, colors, photo))


def avatar(given):
    want = {k: float(given["body"][k]) for k in KEYS}
    body, *_ = _tools()
    v, s, identity, scales = body.fit([want])
    with torch.no_grad():
        got = body.measure(v[0], s[:1], checks=False)
    if any(abs(float(got[k]) / want[k] - 1) > MAX_MISMATCH for k in KEYS):
        raise Rejected("BODY_MISMATCH")
    shape = [round(float(x), 5) for x in (*identity[0], *scales[0])]
    template, skin, shirt, _ = _shapes(shape)
    plain = textured_shirt(template, shirt, np.tile(PLAIN, (TEX, TEX, 1)), PLAIN)
    # Skin under a T-shirt is tucked in. Every T-shirt has this same shape, so the app only has to hide the plain one.
    return export_bytes(body=mannequin(template, skin, shirt), shirt=plain), GLB, {"shape": shape}


def _fetch(url):
    if not url.startswith(("https://", "http://127.0.0.1:")):  # the second is the local test backend
        raise ValueError("address not allowed")
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Miru/1"}), timeout=25) as reply:
        return reply.read(MAX_PHOTO + 1)


def _photo(url, problem="NO_SHIRT_PHOTO"):
    if url.startswith("https://cdn.shopify.com/"):
        url += ("&" if "?" in url else "?") + "width=1400"
    data = _fetch(url)
    if len(data) > MAX_PHOTO:
        raise Rejected(problem)
    try:
        image = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGBA")
    except UnidentifiedImageError:
        raise Rejected(problem)
    return Image.alpha_composite(Image.new("RGBA", image.size, "white"), image).convert("RGB")


def try_on(given):
    return {"shirt": _try_shirt, "pants": _try_pants, "jacket": _try_jacket, "shoes": _try_shoes}[given["slot"]](given)


def _sides(given, choose, problem):
    """The photos that show the item's front and back. One of them can be missing."""
    photos = given["photos"][:10]
    load = [partial(_photo, p["url"], problem) for p in photos]
    front, back = choose(load, [p["alt"] for p in photos], given["side"], given["first_leads"])
    if not front and not back:
        raise Rejected(problem)
    return front, back


def _try_jacket(given):
    return _jacket_layer(given["shape"], *artwork_of(*_sides(given, jacket_photo.choose, "NO_JACKET_PHOTO")))


def _try_pants(given):
    front, back = _sides(given, pants_photo.choose, "NO_PANTS_PHOTO")
    ahead, behind = (panel(*shot) if shot else None for shot in (front, back))
    # Both sides are drawn as seen from the front, so a photo of the back is mirrored. A side without a photo is filled in plainly.
    rear = behind[0][:, ::-1] if behind else back_of(*ahead)
    return _pants_layer(given["shape"], ahead[0] if ahead else back_of(rear, behind[1]), rear, widths((front or back)[1]), given["length"])


def _best_shoe(given):
    """The photo to use and the one shoe in it. A side view shows the most, so it wins over a front view."""
    photos = given["photos"][:8]
    if given.get("spot") or given["first_leads"]:  # the person chose this photo, or its color
        photos = photos[:1]
    best = None
    for each in photos:
        photo = _photo(each["url"], "NO_SHOE_PHOTO")
        cut = shoe_photo.look(photo, given.get("spot"))
        if cut.mask is None:
            continue
        left, top, right, bottom = cut.box
        rank = cut.score + .3 * min((right - left) / (bottom - top), 1.5)
        if best is None or rank > best[0]:
            best = rank, photo, cut
    if best is None or best[2].score < .35:
        raise Rejected("NO_SHOE_PHOTO")
    return best[1:]


def _try_shoes(given):
    photo, cut = _best_shoe(given)
    kind, (alone, mask) = given["style"], shoe_photo.alone(photo, cut)
    made = None
    if cut.score >= shoe_photo.GOOD:
        import shoe_tool  # loads a large model, so only when shoes are made
        try:
            made, _ = shoe.from_tool(shoe_tool.shape(shoe_tool.draw(alone))[0], alone, mask)
        except Exception:  # the standard shape is still worth having
            traceback.print_exc()
    result = {"made_from": "standard" if shoe.doubt(made, kind) else "photo"} if made else {}  # which one to show first
    return _shoe_layer(given["shape"], kind, shoe.palette(alone, mask), made), GLB, result


def _try_shirt(given):
    photos = given["photos"][:10]
    if given["first_leads"]:  # the photo of the chosen color; usually all we need
        shot = look(_photo(photos[0]["url"]))
        if shot.score >= CLEAR and not shot.worn and shot.contrast > 25:
            return _layer(given["shape"], shot.panel, shot.cloth)
    with ThreadPoolExecutor(5) as pool:
        images = list(pool.map(lambda p: _photo(p["url"]), photos))
    best, shots = choose(images, [p["alt"] for p in photos], first_leads=given["first_leads"])
    if best is None or (len(shots) == 1 and shots[0].score < SURE):
        raise Rejected("NO_SHIRT_PHOTO")
    return _layer(given["shape"], shots[best].panel, shots[best].cloth)


def refit(given):
    """A saved item, reshaped for a changed body. Uses its own artwork, so the store isn't asked again."""
    file = _fetch(given["layer"])
    if given["slot"] == "pants":
        art, notes = artwork(file, "pants-in")
        front, back = np.split(np.asarray(art), 2, axis=1)
        return _pants_layer(given["shape"], front, back, np.array(notes["legs"]), notes["length"])
    if given["slot"] == "jacket":
        art, notes = artwork(file, "jacket-closed")
        return _jacket_layer(given["shape"], art, notes["notes"])
    if given["slot"] == "shoes":
        return _shoe_layer(given["shape"], *shoe.again(file)), GLB, {}
    template, _, shirt, _ = _shapes(given["shape"])
    return export_bytes(shirt=wrap(template, shirt, artwork(file)[0])), GLB, {}


def run(job):
    with _one_at_a_time:
        return {"avatar": avatar, "try_on": try_on, "refit": refit}[job["kind"]](job["input"])


def warm_up():
    """Loads the models early, so the first person doesn't wait for them."""
    import sam
    with _one_at_a_time:
        _tools()
        sam._model()
