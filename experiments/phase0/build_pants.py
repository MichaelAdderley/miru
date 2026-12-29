"""Pants test: python build_pants.py photos-folder name,name,... [body] -> out/glb/pants-<body>-<name>.glb"""
import sys, time
from pathlib import Path
import numpy as np, torch
from PIL import Image
from body import Body, N_ID, SCALES
from pants import PantsTemplate, back_of, panel, textured, widths
from pants_photo import look
from outfit import shirt_over, shirt_tucked, skin, trim
from shirt import ShirtTemplate, artwork, export_bytes, wrap

PEOPLE = {  # made-up people
    "mid": dict(height=177, weight=75, chest=99, waist=84, hips=98),
    "short": dict(height=160, weight=58, chest=88, waist=70, hips=95),
    "large": dict(height=178, weight=108, chest=116, waist=110, hips=114),
    "slim": dict(height=188, weight=72, chest=94, waist=78, hips=94),
    "curvy": dict(height=165, weight=88, chest=108, waist=94, hips=118),
}


def tools():
    B = Body()
    with torch.no_grad():
        v, s = B.forward(torch.zeros(1, N_ID), torch.zeros(1, len(SCALES)))
    n = v[0].numpy()
    return B, ShirtTemplate(B, n, s), PantsTemplate(B, n, s)


if __name__ == "__main__":
    src, names = Path(sys.argv[1]), sys.argv[2].split(",")
    who = sys.argv[3].split(",") if len(sys.argv) > 3 else ["mid"]
    out = Path("out/glb"); out.mkdir(parents=True, exist_ok=True)
    B, S, P = tools()
    vs = B.fit([PEOPLE[w] for w in who])[0].numpy()
    art = artwork(Path(f"out/glb/link-{sys.argv[4] if len(sys.argv) > 4 else 'robot'}.glb").read_bytes())[0]
    arts = {}
    for n in names:
        im = Image.open(src / f"{n}.png"); t = time.time(); c = look(im)
        front, cloth = panel(im, c)
        arts[n] = widths(c), front, back_of(front, cloth)
        Image.fromarray(np.concatenate(arts[n][1:], 1)).save(f"out/pants-{n}.png")
        print(n, "score", round(c.score, 2), c.notes, "art", round(time.time() - t, 2), "s", flush=True)
    for w, v in zip(who, vs):
        v = v.copy(); v[:, 1] -= v[:, 1].min()
        for n, (legs, front, back) in arts.items():
            t = time.time(); p = P.build(v, legs)
            worn = S.build(v); body = skin(S, P, v, worn, p)
            legs3d = textured(P, p, front, back)
            over, inside = shirt_over(S, P, worn, p), shirt_tucked(S, P, v, worn, p)
            hem = over[S.hem, 1].mean()
            g = export_bytes(body=body, pants=trim(legs3d, below=hem + 3), shirt=wrap(S, over, art))
            (out / f"pants-{w}-{n}-out.glb").write_bytes(g)
            g = export_bytes(body=body, pants=legs3d, shirt=trim(wrap(S, inside, art, S.uv(worn)), above=P.top_y - 2.5))
            (out / f"pants-{w}-{n}-in.glb").write_bytes(g)
            print(w, n, round(time.time() - t, 2), "s", round(len(g) / 1e6, 2), "MB", flush=True)
