"""How a shirt and pants share the waist: hanging over them, or tucked in."""
import numpy as np
import trimesh
from PIL import Image
from trimesh.visual.material import PBRMaterial
from trimesh.visual.texture import TextureVisuals

from pants import push_out, step, textured
from shirt import _tuck, wrap


def shirt_over(S, P, shirt, pants):
    """Untucked: the shirt's lower part always clears the pants under it."""
    p = shirt.copy()
    low = (p[:, 1] < P.top_y + 4) & (S.sleeve < .05)
    ys = np.linspace(p[S.hem, 1].min() - 1, P.top_y + 5, 40)
    mid = np.c_[np.zeros(40), np.interp(ys, P.up, P.middle[:, 1])]
    p[low] = push_out(p[low], pants[pants[:, 1] > ys[0] - 2], mid, ys, 0.7, 4.0)
    # Spread the change upward, so the cloth drapes over the hips instead of forming a ledge.
    moved = p - shirt
    need, spread = np.linalg.norm(moved, axis=1), moved
    for _ in range(40):
        spread = np.where((np.linalg.norm(spread, axis=1) < need)[:, None], moved, S.L @ spread)
    p = shirt + spread * [1, 0, 1]
    low = p[:, 1] < P.top_y - 1
    low &= S.sleeve < .05
    p[low] = push_out(p[low], pants[pants[:, 1] > ys[0] - 2], mid, ys, 0.4, 4.0)
    return p


def shirt_tucked(S, P, v, shirt, pants):
    """Tucked: the shirt draws in to the waistband with a little fabric folded over it."""
    base = v[S.used]
    n = trimesh.Trimesh(base, S.faces, process=False).vertex_normals.copy()
    for _ in range(12):
        n = S.L @ n
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    snug = base + n * 0.3
    y, body = shirt[:, 1], S.sleeve < .05
    w = (step((P.top_y + 11 - y) / 11) * body)[:, None]
    p = shirt * (1 - w) + snug * w
    # A soft fold just above the waistband.
    fold = np.exp(-((y - P.top_y - 3.2) / 2.2) ** 2) * body
    return p + n * [1, 0, 1] * (0.7 * fold)[:, None]


def trim(mesh, above=None, below=None):
    """Leaves out the part another layer covers. The app can do the same without a new file."""
    y = mesh.vertices[mesh.faces][:, :, 1]
    keep = np.ones(len(y), bool)
    if above is not None:
        keep &= y.max(1) > above
    if below is not None:
        keep &= y.min(1) < below
    out = mesh.copy()
    out.update_faces(keep)
    return out


def skin(S, P, v, shirt, pants, color=(205, 192, 182, 255)):
    """The body without the skin that a shirt and pants cover."""
    seen = np.zeros(len(v), bool)
    seen[S.body_faces.ravel()] = True
    gone = P.inner | ~seen
    f = P.faces_all[~gone[P.faces_all].all(1)]
    used, inv = np.unique(f, return_inverse=True)
    normals = trimesh.Trimesh(v, P.faces_all, process=False).vertex_normals[used]
    mat = PBRMaterial(baseColorFactor=color, metallicFactor=0.0, roughnessFactor=0.8, name="mannequin")
    return trimesh.Trimesh(_tuck(S, v, shirt)[used], inv.reshape(-1, 3), vertex_normals=normals, process=False, visual=TextureVisuals(material=mat))


def _shape_only(S, p, uv):
    """A shirt's shape without artwork. Each shirt brings its own, laid out the same way."""
    return wrap(S, p, Image.new("RGB", (2, 1), "white"), uv)


def pants_pieces(S, P, v, legs, front, back, notes=None):
    """Everything that changes when these pants go on, for the body v.

    A name is the item, then when it is shown: always, or only with the shirt "in" or "out".
    All T-shirts have the same shape on one body, so these shirt shapes fit every one of them.
    """
    shirt = S.build(v)
    p = P.build(v, legs)
    worn = textured(P, p, front, back)
    worn.metadata = notes or {}
    over, tucked = shirt_over(S, P, shirt, p), shirt_tucked(S, P, v, shirt, p)
    uv = S.uv(shirt)
    return {
        "body": skin(S, P, v, shirt, p),
        "pants-in": worn,
        "pants-out": trim(worn, below=over[S.hem, 1].mean() + 3),
        "shirt-in": trim(_shape_only(S, tucked, uv), above=P.top_y - 2.5),
        "shirt-out": _shape_only(S, over, uv),
    }
