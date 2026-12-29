"""Sample-store links -> 3D try-ons: python build_links.py [seen|unseen_links|unseen_links_2]"""
import io, json, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import torch
from PIL import Image, ImageOps
from body import Body, N_ID, SCALES
from links import fetch, LinkError
from photos import choose
from shirt import ShirtTemplate, textured_shirt, mannequin, export

# Chosen before any result was seen, hard cases included.
LINKS = [
    ("plain", "https://demostore.mock.shop/products/men-t-shirt", "Ocean"),
    ("pocket-logo", "https://everyday-chapters-2c5af13b-feed-light-as-art-d46a8a34.liquid.mock.shop/products/fruit-stand", None),
    ("dress-form", "https://vintage-graphic-tees-iron.liquid.mock.shop/products/snack-counter", None),
    ("on-model", "https://gardening-tees-gathered.liquid.mock.shop/products/tomato-vine", None),
    ("brush-marks", "https://art-tees-cheer.liquid.mock.shop/products/brush-marks", None),
    ("grey-heather", "https://graphic-tees-cheer.liquid.mock.shop/products/first-pour", None),
    ("dark-graphic", "https://glow-t-shirts-plain.liquid.mock.shop/products/souvenir-beam", None),
    ("big-text", "https://tees-activism-cheer.liquid.mock.shop/products/equal-protection", None),
    ("white-on-white", "https://aviation-graphic-tees-shell.liquid.mock.shop/products/jet-bridge", None),
    ("robot", "https://graphic-t-shirts-birdy.liquid.mock.shop/products/robot-feelings", None),
]
PERSON = dict(height=177, weight=75, chest=99, waist=84, hips=98)


def load(url):
    req = urllib.request.Request(url + ("&" if "?" in url else "?") + "width=1400", headers={"user-agent": "curl/8"})
    with urllib.request.urlopen(req, timeout=25) as r:
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(r.read()))).convert("RGBA")
    white = Image.new("RGBA", im.size, "white")
    return Image.alpha_composite(white, im).convert("RGB")


if __name__ == "__main__":
    out, pics = Path("out/glb"), Path("out/links")
    out.mkdir(parents=True, exist_ok=True); pics.mkdir(parents=True, exist_ok=True)
    B = Body()
    with torch.no_grad():
        nv, ns = B.forward(torch.zeros(1, N_ID), torch.zeros(1, len(SCALES)))
    T = ShirtTemplate(B, nv[0].numpy(), ns)
    v = B.fit([PERSON])[0][0].numpy(); v[:, 1] -= v[:, 1].min()
    p, body, report = T.build(v), mannequin(T, v), {}
    which = sys.argv[1] if len(sys.argv) > 1 else "seen"
    todo = LINKS if which == "seen" else [(d["name"], d["link"], None) for d in json.load(open(f"{which}.json"))]
    for name, link, color in todo:
        t = time.time()
        try:
            item = fetch(link)
            urls = [i["url"] for i in item["photos"]]
            alts = [i["alt"] for i in item["photos"]]
            if item["color_photos"].get(color):  # the chosen colour's own photo leads
                urls, alts = [item["color_photos"][color], *urls], ["", *alts]
            with ThreadPoolExecutor(5) as ex:
                shots_in = list(ex.map(load, urls))
            t_link = time.time() - t
            n, shots = choose(shots_in, alts, first_leads=bool(color))
            if n is None:
                raise ValueError("no usable photo: " + "; ".join(shots[0].notes))
            s = shots[n]
            cut = Image.composite(shots_in[n], Image.new("RGB", shots_in[n].size, (255, 0, 200)), Image.fromarray((s.mask * 255).astype("uint8")))
            cut.thumbnail((400, 400)); cut.save(pics / f"{name}-cut.png"); shots_in[n].save(pics / f"{name}.jpg")
            mb = export(out / f"link-{name}.glb", body, textured_shirt(T, p, s.panel, s.cloth))
            report[name] = dict(ok=True, title=item["title"], price=item["price"], photo=f"{n + 1} of {len(urls)}", score=round(s.score, 2),
                                worn=s.worn, link_s=round(t_link, 2), build_s=round(time.time() - t - t_link, 2), mb=round(mb, 2))
        except (LinkError, ValueError) as e:
            report[name] = dict(ok=False, why=str(e))
        print(name, report[name], flush=True)
    Path(f"out/links-{which}.json").write_text(json.dumps(report, indent=1))
