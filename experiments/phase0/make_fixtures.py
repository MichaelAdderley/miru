"""Makes the Prototype gate's 3D files: python make_fixtures.py  ->  ../../assets/fixtures

One made-up mannequin, one shirt in two sizes and one pair of pants. The shirt is shaped to the chest width and length written
in outfit.json, so a real product's numbers can replace the made-up ones. Each piece is saved as GLB and then converted to
USDZ, and the finished files are measured against the JSON. Needs macOS, for Apple's usdcat, usdzip and usdchecker."""
import json, subprocess, sys, tempfile
from pathlib import Path

import numpy as np
import torch
import trimesh
from scipy import ndimage
from trimesh.visual.material import PBRMaterial
from trimesh.visual.texture import TextureVisuals

from body import Body, N_ID, SCALES
from mannequin import ArmsDown, faceless
from outfit import skin
from pants import STEPS, PantsTemplate, step
from shirt import ShirtTemplate, export_bytes

OUT = Path(__file__).resolve().parents[2] / "assets/fixtures"
# Made up. The size comparison in the app uses the same person, so the avatar and the numbers agree.
PERSON = dict(height=177, weight=75) | {m["area"]: m["value"] for m in json.loads((OUT / "outfit.json").read_text())["wearer"]}
PLASTER, IVORY, BLUE = (226, 224, 220), (236, 232, 224), (62, 78, 104)
TURNS = np.linspace(-np.pi, np.pi, 72, endpoint=False)
CLOSE = 1.0  # cm a finished file may differ from the JSON


# --- Shape ---

def outline(p, y, middle, band=1.8):
    """How far points near one height reach from the middle, in each direction."""
    q = p[abs(p[:, 1] - y) < band]
    ang, rad = np.arctan2(q[:, 0], q[:, 2] - middle), np.hypot(q[:, 0], q[:, 2] - middle)
    which = ((ang + np.pi) / (2 * np.pi) * len(TURNS)).astype(int) % len(TURNS)
    out = np.array([rad[which == k].max() if (which == k).any() else np.nan for k in range(len(TURNS))])
    ok = ~np.isnan(out)
    return np.interp(TURNS, TURNS[ok], out[ok], period=2 * np.pi)


def around(r):
    x = np.c_[np.sin(TURNS) * r, np.cos(TURNS) * r]
    return np.linalg.norm(x - np.roll(x, 1, 0), axis=1).sum()


def rounded(r, by=2.0):
    k = np.exp(-0.5 * (np.arange(-8, 9) / by) ** 2)
    return np.convolve(np.r_[r[-8:], r, r[:8]], k / k.sum(), "valid")


def sized_shirt(S, v, pants, chest, length):
    """The template follows the body. This hangs it straight from the chest instead, at the size's own width and length."""
    p = S.build(v, ease=1.0 + max(chest - 54, 0) * 0.12)
    torso = S.sleeve < 0.05
    pit = underarm(p, S.faces)
    # Length: everything below the armpits stretches evenly.
    low, hem = p[:, 1].min(), p[:, 1].max() - length
    below = torso & (p[:, 1] < pit)
    p[below, 1] = pit - (pit - p[below, 1]) * (pit - hem) / (pit - low)

    middle = (lambda q: (q[:, 2].max() + q[:, 2].min()) / 2)(p[torso & (abs(p[:, 1] - pit + 3) < 2)])
    shape = rounded(outline(p[torso], pit - 3, middle))
    under = np.concatenate([v[S.used][torso], pants])
    ys = np.linspace(hem, pit + 1, 40)
    rings = []
    for y in ys:
        least = rounded(np.maximum(outline(under, y, middle), outline(under, y - 1.5, middle))) + 0.9
        small, big = 0.3, 2.5
        for _ in range(24):  # the scale at which the cloth is exactly as wide as the size says
            k = (small + big) / 2
            small, big = (k, big) if around(np.maximum(least, k * shape)) < 2 * chest else (small, k)
        rings.append(rounded(np.maximum(least, small * shape), 1.0))
    rings = np.array(rings)
    for _ in range(3):
        rings[1:-1] = (rings[:-2] + 2 * rings[1:-1] + rings[2:]) / 4
    for k in range(len(rings)):
        rings[k] *= 2 * chest / around(rings[k])

    ang = np.arctan2(p[:, 0], p[:, 2] - middle)
    rad = np.hypot(p[:, 0], p[:, 2] - middle)
    row = np.clip((p[:, 1] - ys[0]) / (ys[1] - ys[0]), 0, len(ys) - 1.001)
    i, col = row.astype(int), (ang + np.pi) / (2 * np.pi) * len(TURNS)
    a, b, t = col.astype(int) % len(TURNS), (col.astype(int) + 1) % len(TURNS), col % 1
    at = lambda r: rings[r, a] * (1 - t) + rings[r, b] * t
    want = at(i) * (1 - row % 1) + at(i + 1) * (row % 1)
    push = (want - rad)[:, None] * np.c_[np.sin(ang), np.zeros(len(p)), np.cos(ang)]
    # Exact below the armpits. Above them the change fades out towards the shoulders and sleeves.
    fixed, still = torso & (p[:, 1] <= pit), p[:, 1] > pit + 14
    move = np.where(fixed[:, None], push, 0)
    for _ in range(150):
        move = np.where(fixed[:, None], push, np.where(still[:, None], 0, S.L @ move))
    p = p + move
    # Softens the bend where the exact part begins.
    bend = np.exp(-(((p[:, 1] - pit) / 5) ** 2))[:, None] * (S.sleeve < 0.5)[:, None]
    for _ in range(12):
        p = p + 0.5 * bend * (S.L @ p - p)
    # Softening narrows the cloth a little, so each level goes back to the size's width.
    levels = np.arange(p[:, 1].min() + 1, pit, 1.5)
    ratio = [2 * chest / loops(p, S.faces, y)[0] for y in levels]
    grow = 1 + (np.interp(p[:, 1], levels, ratio) - 1) * (1 - step((p[:, 1] - pit) / 9)) * (1 - S.sleeve)
    p = np.c_[p[:, 0] * grow, p[:, 1], middle + (p[:, 2] - middle) * grow]

    # The collar lies closer to the neck instead of standing away from it.
    base = v[S.used]
    collar = np.zeros(len(p))
    collar[S.collar] = 1
    for _ in range(8):
        collar = np.maximum(collar, S.L @ collar)
    n = trimesh.Trimesh(base, S.faces, process=False).vertex_normals
    for _ in range(3):
        n = S.L @ n
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    p = p - n * (np.maximum(((p - base) * n).sum(1) - 0.8, 0) * step(collar))[:, None]
    ring = S.collar[np.argsort(np.arctan2(*(p[S.collar] - p[S.collar].mean(0))[:, [0, 2]].T))]
    p[ring] = ndimage.gaussian_filter1d(p[ring], 1.5, axis=0, mode="wrap")
    # The collar moved a little, so the hem makes up the difference.
    below = p[:, 1] < pit
    p[below, 1] += (np.ptp(p[:, 1]) - length) * ((pit - p[below, 1]) / (pit - p[:, 1].min()))
    return p


# --- Measuring ---

def loops(p, faces, y):
    """The length of each closed outline at one height, longest first."""
    cut = trimesh.Trimesh(p, faces, process=False).section([0, 1, 0], [0, y, 0])
    if cut is None:
        return []
    return sorted((np.linalg.norm(np.diff(cut.vertices[e.points], axis=0), axis=1).sum() for e in cut.entities), reverse=True)


def underarm(p, faces):
    """The height where the sleeves join the body: the highest level with only one outline over the chest."""
    top = p[:, 1].max()
    single = [y for y in np.arange(top - 40, top - 10, 0.5) if len(loops(p, faces, y)) == 1 and len(loops(p, faces, y - 0.5)) == 1]
    first = next((y for y in np.arange(top - 40, top - 10, 0.5) if len(loops(p, faces, y)) > 1), None)
    return first - 0.5 if first else max(single)


def measured(slot, glb, pit):
    """What a finished file measures, in cm. `pit` is where the sleeves joined the body before the arms came down."""
    (mesh,) = trimesh.load(glb, process=False).geometry.values()
    p, faces = mesh.vertices * 100, mesh.faces
    if slot == "shirt":
        return {"chest": loops(p, faces, pit - 2)[0] / 2, "length": np.ptp(p[:, 1])}
    crotch = max(y for y in np.arange(p[:, 1].min() + 20, p[:, 1].max(), 0.25) if len(loops(p, faces, y)) == 2)
    edges, uses = np.unique(np.sort(faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2), 1), axis=0, return_counts=True)
    rim = p[np.unique(edges[uses == 1]), 1]
    return {"waist": loops(p, faces, p[:, 1].max() - 1)[0] / 2, "inseam": crotch - rim[rim < crotch].mean()}


# --- Files ---

def linear(color):
    """3D files store colors as amounts of light, not as screen values."""
    return (np.array(color) / 255) ** 2.2


def piece(p, faces, color, rough):
    normals = trimesh.Trimesh(p, faces, process=False).vertex_normals.copy()
    factor = (*np.round(linear(color) * 255).astype(int).tolist(), 255)
    material = PBRMaterial(baseColorFactor=factor, metallicFactor=0.0, roughnessFactor=rough, doubleSided=True)
    return trimesh.Trimesh(p, faces, vertex_normals=normals, process=False, visual=TextureVisuals(material=material))


def to_usdz(glb):
    """Converts a GLB with one plain-colored piece."""
    (name, mesh), = trimesh.load(glb, process=False).geometry.items()
    material = mesh.visual.material
    red, green, blue = np.array(material.baseColorFactor[:3]) / 255
    rows = lambda values: "[" + ", ".join("(" + ", ".join(f"{x:.5f}" for x in row) + ")" for row in values) + "]"
    text = f'''#usda 1.0
(
    defaultPrim = "{name}"
    metersPerUnit = 1
    upAxis = "Y"
)
def Xform "{name}"
{{
    def Mesh "Mesh" ( prepend apiSchemas = ["MaterialBindingAPI"] )
    {{
        uniform token subdivisionScheme = "none"
        uniform bool doubleSided = 1
        float3[] extent = {rows([mesh.vertices.min(0), mesh.vertices.max(0)])}
        int[] faceVertexCounts = [{", ".join(["3"] * len(mesh.faces))}]
        int[] faceVertexIndices = [{", ".join(map(str, mesh.faces.ravel()))}]
        point3f[] points = {rows(mesh.vertices)}
        normal3f[] normals = {rows(mesh.vertex_normals)} ( interpolation = "vertex" )
        rel material:binding = </{name}/Material>
    }}
    def Material "Material"
    {{
        token outputs:surface.connect = </{name}/Material/Surface.outputs:surface>
        def Shader "Surface"
        {{
            uniform token info:id = "UsdPreviewSurface"
            color3f inputs:diffuseColor = ({red:.4f}, {green:.4f}, {blue:.4f})
            float inputs:metallic = 0
            float inputs:roughness = {material.roughnessFactor}
            token outputs:surface
        }}
    }}
}}
'''
    target = glb.with_suffix(".usdz")
    with tempfile.TemporaryDirectory() as folder:
        plain, binary = Path(folder, f"{glb.stem}.usda"), Path(folder, f"{glb.stem}.usdc")
        plain.write_text(text)
        subprocess.run(["usdcat", plain, "-o", binary], check=True)
        target.unlink(missing_ok=True)
        subprocess.run(["usdzip", target, binary.name], check=True, cwd=folder, stdout=subprocess.DEVNULL)
    subprocess.run(["usdchecker", "--arkit", target], check=True, stdout=subprocess.DEVNULL)
    return target


def save(file, slot, mesh):
    glb = OUT / f"{file}.glb"
    glb.write_bytes(export_bytes(**{slot: mesh}))
    print(f"{file}: {len(mesh.faces)} triangles, {to_usdz(glb).stat().st_size / 1e6:.2f} MB, passes Apple's checker")


if __name__ == "__main__":
    outfit = json.loads((OUT / "outfit.json").read_text())
    B = Body()
    with torch.no_grad():
        neutral, state = B.forward(torch.zeros(1, N_ID), torch.zeros(1, len(SCALES)))
    S, P = ShirtTemplate(B, neutral[0].numpy(), state), PantsTemplate(B, neutral[0].numpy(), state)
    edges, uses = np.unique(np.sort(S.faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2), 1), axis=0, return_counts=True)
    rim = np.unique(edges[uses == 1])
    S.collar = np.setdiff1d(rim[S.sleeve[rim] < 0.3], S.hem)
    fitted, _, identity, scales = B.fit([PERSON])
    v = fitted[0].numpy()
    floor = v[:, 1].min()
    v[:, 1] -= floor

    pants = P.build(v, np.linspace(0.54, 0.36, STEPS))
    shapes = [("pants", outfit["pants"]["sizes"][0], pants, P.faces)]
    for size in outfit["shirt"]["sizes"]:
        shapes.append(("shirt", size, sized_shirt(S, v, pants, **size["measurements"]), S.faces))
    # The clothes were shaped on the person. The mannequin takes over from here.
    display, P.faces_all = faceless(B, v)
    body = skin(S, P, display, shapes[1][2], pants)  # the smaller shirt covers the least, so its body suits both

    lower = ArmsDown(B, v, identity[0], scales[0], floor)
    save("avatar", "body", piece(lower(body.vertices), body.faces, PLASTER, 0.75))
    wrong = False
    for slot, size, p, faces in shapes:
        pit = underarm(p, faces) if slot == "shirt" else None
        worn = lower(p, S.sleeve, pit) if slot == "shirt" else p
        save(size["file"], slot, piece(worn, faces, *((IVORY, 0.9) if slot == "shirt" else (BLUE, 0.9))))
        for point, got in measured(slot, OUT / f"{size['file']}.glb", pit).items():
            want = size["measurements"][point]
            wrong |= abs(got - want) > CLOSE
            print(f"   {point}: {got:.1f} cm in 3D, {want} cm in outfit.json{'   <-- too far off' if abs(got - want) > CLOSE else ''}")
    sys.exit("The 3D files don't match outfit.json" if wrong else 0)
