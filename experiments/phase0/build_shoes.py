"""Shoe test: python build_shoes.py cut-outs-folder shapes-folder name:kind,name:kind,... [bodies]
Reads cut-<name>.png from shoe_photo.py and <name>.ply from shoe_tool.py. Writes, for each body, shoe-<body>-<name>-std (standard shape) and shoe-<body>-<name>-tool (photo-to-3D) in out/glb."""
import json, pickle, sys, time
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage

import shoe
from build_pants import PEOPLE, tools
from shirt import export_bytes

OUT = Path("out/glb")


def cutout(path):
    im = Image.open(path).convert("RGB")
    mask = ndimage.binary_opening((765 - np.asarray(im).astype(int).sum(2)) > 18)
    return im, ndimage.binary_fill_holes(mask)


def make(src, raw, name, kind):
    """Both shoes for one photo. Kept on disk, since they are the same for every body."""
    keep = raw / f"{name}.both.pkl"
    code = max(Path(m.__file__).stat().st_mtime for m in (shoe, shoe.shoe_shapes))
    if not keep.exists() or keep.stat().st_mtime < code:
        im, mask = cutout(src / f"cut-{name}.png")
        t = time.time(); a = shoe.standard(kind, shoe.palette(im, mask)); t1 = time.time()
        b, info = shoe.from_tool(trimesh.load(raw / f"{name}.ply", process=False), im, mask)
        info |= dict(standard_s=round(t1 - t, 1), tool_s=round(time.time() - t1, 1), doubt=bool(shoe.doubt(b, kind)))
        keep.write_bytes(pickle.dumps((a, b, info)))
        print(name, kind, info, flush=True)
    return pickle.loads(keep.read_bytes())


if __name__ == "__main__":
    src, raw = Path(sys.argv[1]), Path(sys.argv[2])
    items = [x.split(":") for x in sys.argv[3].split(",")]
    who = sys.argv[4].split(",") if len(sys.argv) > 4 else ["mid"]
    if who == ["-"]:
        [make(src, raw, *x) for x in items]; sys.exit()
    OUT.mkdir(parents=True, exist_ok=True)
    B, _, _ = tools()
    fit = B.fit([PEOPLE[w] for w in PEOPLE])
    for w in who:
        k = list(PEOPLE).index(w)
        feet = shoe.Feet(B, fit[2][k:k + 1], fit[3][k:k + 1])
        for name, kind in items:
            for how, one in zip(("std", "tool"), make(src, raw, name, kind)):
                t = time.time()
                worn, skin, info = shoe.put_on(feet, one, kind)
                g = export_bytes(**dict(zip(("shoes", "feet"), shoe.pieces(worn, skin, info, feet))))
                (OUT / f"shoe-{w}-{name}-{how}.glb").write_bytes(g)
                print(w, name, kind, how, json.dumps({q: round(float(x), 1) for q, x in info.items()}), round(time.time() - t, 1), "s", round(len(g) / 1e6, 2), "MB", flush=True)
