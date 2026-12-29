"""Jacket test: python build_jackets.py photos-folder name,name,... [bodies]
Writes what the app would keep: base-<body>, shirt-<body>, legs-<body>-<pants> and jacket-<body>-<name> in out/glb."""
import os, sys, time
from pathlib import Path
import numpy as np, torch
from PIL import Image
import jacket_photo
from body import N_ID, SCALES
from build_pants import PEOPLE, tools
from jacket import JacketTemplate, artwork_of, jacket_pieces
from shirt import artwork, export_bytes, mannequin, wrap

OUT = Path("out/glb")
BACK = set(filter(None, os.environ.get("BACK", "").split(",")))  # names whose photo shows the back; the app will ask


def template(B):
    with torch.no_grad():
        v, s = B.forward(torch.zeros(1, N_ID), torch.zeros(1, len(SCALES)))
    return JacketTemplate(B, v[0].numpy(), s)


def bodies(B, who):
    """Standing body and joints for made-up people."""
    fit = B.fit([PEOPLE[w] for w in who])
    v, s = fit[0].detach().numpy().copy(), fit[1].detach().numpy()
    for k, w in enumerate(who):
        low = v[k][:, 1].min()
        yield w, v[k] - [0, low, 0], s[k][:, :3] - [0, low, 0]


if __name__ == "__main__":
    src, names = Path(sys.argv[1]), sys.argv[2].split(",")
    who = sys.argv[3].split(",") if len(sys.argv) > 3 else ["mid"]
    OUT.mkdir(parents=True, exist_ok=True)
    B, S, P = tools(); T = template(B)
    art = {}
    for n in names:
        side = "back" if n in BACK else "front"
        im = Image.open(src / f"{n}.png").convert("RGB"); t = time.time(); c = jacket_photo.look(im)
        art[n] = artwork_of(*((None, (im, c)) if side == "back" else ((im, c), None)))
        notes = art[n][1]
        art[n][0].save(f"out/jacket-{n}.png")
        print(n, round(c.score, 2), c.notes, "length", round(float(notes["length"]), 2), "collar", round(float(notes["collar"]), 2), "read", round(time.time() - t, 2), "s", flush=True)
    robot = artwork(Path("out/glb/link-robot.glb").read_bytes())[0]
    for w, v, joints in bodies(B, who):
        shirt = S.build(v)
        (OUT / f"base-{w}.glb").write_bytes(export_bytes(body=mannequin(S, v, shirt), shirt=wrap(S, shirt, robot)))
        for n, (atl, notes) in art.items():
            t = time.time()
            g = export_bytes(**jacket_pieces(T, S, P, v, joints, atl, notes))
            (OUT / f"jacket-{w}-{n}.glb").write_bytes(g)
            print(w, n, round(time.time() - t, 2), "s", round(len(g) / 1e6, 2), "MB", flush=True)
