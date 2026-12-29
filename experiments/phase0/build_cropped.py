"""Cropped pants for the shoe demo, so shoes and ankles show: python build_cropped.py photo.png -> out/glb/legs-<body>-crop.glb"""
import sys
from pathlib import Path
import torch
from PIL import Image
from body import N_ID, SCALES
from build_jackets import bodies
from build_pants import PEOPLE, tools
from outfit import pants_pieces
from pants import PantsTemplate, back_of, panel, widths
from pants_photo import look
from shirt import export_bytes

im = Image.open(sys.argv[1]).convert("RGB"); c = look(im)
front, cloth = panel(im, c)
B, S, _ = tools()
with torch.no_grad():
    v, s = B.forward(torch.zeros(1, N_ID), torch.zeros(1, len(SCALES)))
P = PantsTemplate(B, v[0].numpy(), s, .75)
for w, v, _ in bodies(B, list(PEOPLE)):
    g = export_bytes(**pants_pieces(S, P, v, widths(c), front, back_of(front, cloth)))
    Path(f"out/glb/legs-{w}-crop.glb").write_bytes(g); print(w, len(g))
