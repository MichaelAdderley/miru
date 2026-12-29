"""Build test try-ons: python build.py  ->  out/glb/*.glb"""
import json, time
from pathlib import Path
import torch
from PIL import Image
from body import Body, N_ID, SCALES
from photos import look
from shirt import ShirtTemplate, textured_shirt, mannequin, export

# Made-up people. cm and kg.
PEOPLE = {"average": dict(height=177, weight=75, chest=99, waist=84, hips=98),
          "small": dict(height=160, weight=55, chest=86, waist=69, hips=94),
          "large": dict(height=189, weight=108, chest=117, waist=108, hips=114)}
out = Path("out/glb"); out.mkdir(parents=True, exist_ok=True)
t0 = time.time(); B = Body()
with torch.no_grad():
    nv, ns = B.forward(torch.zeros(1, N_ID), torch.zeros(1, len(SCALES)))
T = ShirtTemplate(B, nv[0].numpy(), ns)
fv, fs, _, _ = B.fit(list(PEOPLE.values()))
report = {"load_and_fit_s": round(time.time() - t0, 1), "people": {}, "shirts": {}}
bodies = {}
for i, (who, want) in enumerate(PEOPLE.items()):
    with torch.no_grad(): got = B.measure(fv[i], fs[i:i+1])
    report["people"][who] = {k: [want.get(k), round(float(x), 1)] for k, x in got.items()}
    v = fv[i].numpy(); v[:, 1] -= v[:, 1].min(); bodies[who] = (v, T.build(v))
photos = sorted(Path("out/photos").glob("*.png"))
for photo in photos:
    for who in (PEOPLE if photo.stem == "large-graphic" else ["average"]):
        v, p = bodies[who]; t = time.time()
        try:
            shot = look(Image.open(photo).convert('RGB'))
            if shot.mask is None: raise ValueError('; '.join(shot.notes))
            shirt = textured_shirt(T, p, shot.panel, shot.cloth); body = mannequin(T, v)
            mb = export(out / f"{photo.stem}--{who}.glb", body, shirt)
            report["shirts"][f"{photo.stem}--{who}"] = dict(ok=True, seconds=round(time.time() - t, 2), mb=round(mb, 2), triangles=len(shirt.faces) + len(body.faces))
        except ValueError as e:
            report["shirts"][f"{photo.stem}--{who}"] = dict(ok=False, why=str(e))
Path("out/report.json").write_text(json.dumps(report, indent=1)); print(json.dumps(report, indent=None))
