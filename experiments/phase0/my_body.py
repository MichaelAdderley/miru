"""Body test for one real person: python my_body.py path/to/measurements.json [shirt-name]

Keep the file outside this project. It looks like this, with "in" and "lb" also allowed:
{"length": "cm", "mass": "kg", "height": 0, "weight": 0, "chest": 0, "waist": 0, "hips": 0, "shoulders": 0, "thigh": 0}
Optional: "guessed": ["chest", ...] marks estimates, "inseam" prints a rough leg check, and null shoulders or thigh are skipped.
Shoulders and thigh are only compared at the end. The fit never sees them. The 3D file is saved next to the measurements.
"""
import json, sys, time
from pathlib import Path
import torch
from PIL import Image
from body import Body, KEYS, N_ID, SCALES
from photos import look
from shirt import ShirtTemplate, export, mannequin, textured_shirt

HERE = Path(__file__).resolve().parent
CHECKS, LIMIT = ("shoulders", "thigh"), 3.0
# Far outside these, it is more likely a typo or the wrong unit.
SANE = dict(height=(135, 215), weight=(35, 200), chest=(65, 170), waist=(50, 170), hips=(65, 170), shoulders=(30, 62), thigh=(35, 95))

path = Path(sys.argv[1]).expanduser().resolve()
if HERE.parents[1] in path.parents:
    sys.exit("Move the measurements outside the project folder first.")
raw = json.loads(path.read_text())
to = {k: (0.45359237 if raw["mass"] == "lb" else 1) if k == "weight" else (2.54 if raw["length"] == "in" else 1) for k in SANE}
if raw["length"] not in ("cm", "in") or raw["mass"] not in ("kg", "lb"):
    sys.exit('Use "cm" or "in" for length, and "kg" or "lb" for mass.')
missing = [k for k in KEYS if not raw.get(k)]
if missing:
    sys.exit(f"Missing: {', '.join(missing)}")
me = {k: raw[k] * to[k] for k in SANE if raw.get(k)}
guessed = raw.get("guessed", [])
odd = [k for k, (lo, hi) in SANE.items() if k in me and not lo <= me[k] <= hi]
if odd:
    sys.exit(f"Check these, they look like a typo or the wrong unit: {', '.join(odd)}")

t = time.time()
B = Body()
v, s, _, _ = B.fit([{k: me[k] for k in KEYS}])
with torch.no_grad():
    got = {k: float(x) for k, x in B.measure(v[0], s[:1]).items()}
    nv, ns = B.forward(torch.zeros(1, N_ID), torch.zeros(1, len(SCALES)))
print(f"{'':10}{'tape':>8}{'3D body':>9}{'off by':>8}   (cm, kg)")
for k in (*KEYS, *CHECKS):
    if k not in me:
        print(f"{k:10}{'-':>8}{got[k]:9.1f}{'-':>8}   <- not measured")
        continue
    print(f"{k:10}{me[k]:8.1f}{got[k]:9.1f}{got[k] - me[k]:+8.1f}" + ("   <- not entered" if k in CHECKS else "   <- a guess" if k in guessed else ""))
if any(abs(got[k] / me[k] - 1) > 0.015 for k in KEYS):
    print("The body could not match the entered numbers, so re-check them before trusting the result.")
skipped = [k for k in CHECKS if k not in me]
if skipped or guessed:
    print(f"NO RESULT: not an accuracy test (skipped: {', '.join(skipped) or 'none'}; guessed: {', '.join(guessed) or 'none'})")
else:
    print("PASS" if all(abs(got[k] - me[k]) <= LIMIT for k in CHECKS) else "FAIL", f"(shoulders and thigh within {LIMIT:g} cm)")
print(f"{time.time() - t:.0f} s")
if raw.get("inseam"):
    print(f"inseam {raw['inseam'] * to['height']:.1f}, crotch to floor on the 3D body {float(v[0][B.crotch, 1] - v[0][:, 1].min()):.1f}")
skin = v[0].numpy(); skin[:, 1] -= skin[:, 1].min()
T = ShirtTemplate(B, nv[0].numpy(), ns)
shot = look(Image.open(HERE / f"out/photos/{sys.argv[2] if len(sys.argv) > 2 else 'large-graphic'}.png").convert("RGB"))
export(path.with_name("body.glb"), mannequin(T, skin), textured_shirt(T, T.build(skin), shot.panel, shot.cloth))
print("Saved", path.with_name("body.glb"))
