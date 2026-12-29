"""Does the picker choose a front photo? Sets are made from sample-store photos: python test_picker.py"""
import json
import numpy as np
from PIL import Image
from scipy import ndimage
from build_links import LINKS, load
from links import fetch
from photos import choose, look

SOCKS = "https://everyday-chapters-2c5af13b-feed-light-as-art-d46a8a34.liquid.mock.shop/products/morning-bun"


def back_of(im, shot):
    """Paint the print out, as if photographed from behind."""
    a = np.asarray(im).astype(float)
    inner = ndimage.binary_erosion(shot.mask, iterations=14)
    d = np.linalg.norm(a - shot.cloth, axis=2)
    ink = ndimage.binary_dilation(inner & (d > 26), iterations=9) & inner
    idx = ndimage.distance_transform_edt(ink | ~shot.mask, return_distances=False, return_indices=True)
    a[ink] = ndimage.gaussian_filter(a[idx[0], idx[1]], (6, 6, 0))[ink]
    return Image.fromarray(a.astype(np.uint8))


def close_up(im):
    w, h = im.size
    return im.crop((int(w * .34), int(h * .3), int(w * .66), int(h * .55))).resize((w, int(w * .78)))


def side_on(im):
    w, h = im.size
    return im.transform((w, h), Image.PERSPECTIVE, (2.6, .1, -w * .8, .35, 1.2, -h * .15, .0009, 0), fillcolor=im.getpixel((5, 5)))


def recolour(im):
    h, s, v = im.convert("HSV").split()
    return Image.merge("HSV", (h.point(lambda x: (x + 110) % 256), s.point(lambda x: min(255, x + 120)), v)).convert("RGB")


if __name__ == "__main__":
    socks = load(fetch(SOCKS)["photos"][0]["url"])
    bases = [(n, u) for n, u, _ in LINKS if n not in ("plain", "white-on-white")] + [(d["name"], d["link"]) for d in json.load(open("unseen_links.json"))[:4]]
    orders = [["front", "back", "close", "side"], ["close", "front", "back", "colour"], ["side", "front", "back", "socks"], ["socks", "close", "front", "back"]]
    right = 0
    for i, (name, link) in enumerate(bases):
        front = load(fetch(link)["photos"][0]["url"])
        make = dict(front=lambda: front, back=lambda: back_of(front, look(front)), close=lambda: close_up(front),
                    side=lambda: side_on(front), colour=lambda: recolour(front), socks=lambda: socks)
        order = orders[i % 4]
        n, shots = choose([make[k]() for k in order])
        got = order[n] if n is not None else None
        right += got == "front"
        print("ok " if got == "front" else "BAD", name, "->", got, [(k, round(s.score, 2), s.notes) for k, s in zip(order, shots)])
    item = fetch("https://demostore.mock.shop/products/men-t-shirt")
    n, shots = choose([load(p["url"]) for p in item["photos"]], [p["alt"] for p in item["photos"]])
    print("ok " if n == 0 else "BAD", "real 8-photo product -> photo", n, [(round(s.score, 2), s.notes) for s in shots])
    n, shots = choose([socks, close_up(socks)])
    print("ok " if n is None else "BAD", "socks only ->", n, [(round(s.score, 2), s.notes) for s in shots])
    print(f"{right}/{len(bases)} made-up sets")
