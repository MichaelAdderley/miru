"""T-shirt template that follows any fitted body, plus artwork taken from a flat product photo."""
import io

import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage, sparse
from scipy.interpolate import NearestNDInterpolator
from trimesh.visual.material import PBRMaterial
from trimesh.visual.texture import TextureVisuals

TEX = 1024  # pixels per panel; front and back sit side by side


def _smooth_matrix(faces, n):
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    a = sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    a = ((a + a.T) > 0).astype(float)
    return sparse.diags(1 / np.maximum(np.asarray(a.sum(1)).ravel(), 1)) @ a


class ShirtTemplate:
    """Picks which body triangles the shirt covers, once, on the neutral body."""

    def __init__(self, body, neutral, state):
        self.faces_all = body.faces.numpy()
        J = lambda n: state[0, body.names.index(n), :3].numpy()
        name = np.array(body.names)[body.main_joint]
        starts = lambda *k: np.array([any(x in n for x in k) for n in name])
        arm_l, arm_r = J("l_uparm"), J("r_uparm")
        reach = np.zeros(len(neutral))
        for side, joint, elbow in (("l_", arm_l, J("l_lowarm")), ("r_", arm_r, J("r_lowarm"))):
            axis = (elbow - joint) / np.linalg.norm(elbow - joint)
            on = np.char.startswith(name.astype(str), side) & starts("uparm", "lowarm", "wrist", "thumb", "index", "middle", "ring", "pinky")
            reach[on] = ((neutral[on] - joint) @ axis) / np.linalg.norm(elbow - joint)
        hip, neck = J("l_upleg")[1], J("c_neck")[1]
        self.hip, self.neck = "l_upleg", "c_neck"
        # Crew neckline: an oval around the neck, dropping a little at the front.
        nx, nz = neutral[:, 0] / 7.6, (neutral[:, 2] - J("c_neck")[2] - 0.5) / 8.0
        opening = (nx ** 2 + nz ** 2 < 1) & (neutral[:, 1] > neck - 4.0)
        keep = (neutral[:, 1] > hip - 9) & (neutral[:, 1] < neck + 9) & ~opening & (reach < 0.62) & ~starts("head", "jaw", "eye", "teeth", "tongue")
        faces = self.faces_all[keep[self.faces_all].all(1)]
        comp = trimesh.graph.connected_components(trimesh.graph.face_adjacency(faces), nodes=np.arange(len(faces)))
        faces = faces[max(comp, key=len)]
        self.used, inv = np.unique(faces, return_inverse=True)
        self.faces = inv.reshape(-1, 3)
        self.sleeve = np.clip(reach[self.used] / 0.12, 0, 1)
        self.L = _smooth_matrix(self.faces, len(self.used))
        e = np.sort(np.concatenate([self.faces[:, [0, 1]], self.faces[:, [1, 2]], self.faces[:, [2, 0]]]), 1)
        e, n = np.unique(e, axis=0, return_counts=True)
        rim = np.unique(e[n == 1])
        self.hem = rim[neutral[self.used][rim, 1] < hip]
        # Body skin well inside the shirt is removed so it can never poke through.
        edge = np.zeros(len(neutral), bool)
        edge[self.used] = True
        inner = edge.copy()
        nb = _smooth_matrix(self.faces_all, len(neutral))
        for _ in range(4):
            inner &= np.asarray(nb @ inner.astype(float)).ravel() > 0.999
        self.body_faces = self.faces_all[~inner[self.faces_all].all(1)]

    def build(self, v, ease=1.3):
        """Shirt vertices for body vertices v (cm). ease = gap between skin and fabric."""
        base = v[self.used]
        n = trimesh.Trimesh(base, self.faces, process=False).vertex_normals.copy()
        for _ in range(12):
            n = self.L @ n
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        p = base + n * (ease + 0.7 * self.sleeve[:, None])
        p = self._hang(p)
        floor = base + n * 0.55
        for _ in range(14):
            q = p + 0.55 * (self.L @ p - p)
            q = q + 0.0
            below = ((q - floor) * n).sum(1)
            p = q + n * np.maximum(-below, 0)[:, None]
        return self._level_hem(p)

    def _level_hem(self, p):
        """Keep the bottom edge flat instead of following the legs."""
        c = p[self.hem].mean(0)
        turn = lambda q: np.arctan2(q[:, 0] - c[0], q[:, 2] - c[2])
        o = np.argsort(turn(p[self.hem]))
        ring = p[self.hem][o]
        line = np.percentile(ring[:, 1], 60)
        gap = np.interp(turn(p), turn(ring), line - ring[:, 1], period=2 * np.pi)
        w = np.clip(1 - (p[:, 1] - ring[:, 1].min()) / 16, 0, 1) * (self.sleeve < 0.05)
        out = p.copy()
        out[:, 1] += gap * w
        out[self.hem, 1] = line
        return out

    def _hang(self, p):
        """Below the chest, fabric falls almost straight instead of hugging the waist."""
        torso = self.sleeve < 0.05
        top, low = np.percentile(p[torso, 1], 99), p[torso, 1].min()
        chest_y = low + 0.66 * (top - low)
        c = p[torso & (abs(p[:, 1] - chest_y) < 4)].mean(0)
        ang = np.arctan2(p[:, 0] - c[0], p[:, 2] - c[2])
        rad = np.hypot(p[:, 0] - c[0], p[:, 2] - c[2])
        bins = np.linspace(-np.pi, np.pi, 49)
        ring = torso & (abs(p[:, 1] - chest_y) < 3)
        which = np.digitize(ang, bins) - 1
        prof = np.array([rad[ring & (which == b)].max() if (ring & (which == b)).any() else np.nan for b in range(48)])
        ok = ~np.isnan(prof)
        prof = np.interp(np.arange(48), np.arange(48)[ok], prof[ok])
        prof = ndimage.gaussian_filter1d(prof, 1.5, mode="wrap")
        want = np.interp(ang, (bins[:-1] + bins[1:]) / 2, prof, period=2 * np.pi) * 0.93
        fall = np.clip((chest_y - p[:, 1]) / 9, 0, 1) * torso
        grow = np.maximum(want - rad, 0) * fall * 0.8
        out = p.copy()
        out[:, 0] += np.sin(ang) * grow
        out[:, 2] += np.cos(ang) * grow
        return out

    def uv(self, p):
        """Unwrap like a shirt laid flat. Torso width follows the cloth, so prints are not squashed."""
        torso = self.sleeve < 0.05
        top, low = p[torso, 1].max(), p[torso, 1].min()
        tall = top - low
        c = np.array([0, 0, p[torso, 2].mean()])
        ang = np.arctan2(p[:, 0] - c[0], p[:, 2] - c[2])
        rows = np.linspace(low, low + 0.70 * tall, 24)
        grid = np.linspace(-np.pi, np.pi, 97)
        table, half = [], []
        for y in rows:
            m = torso & (abs(p[:, 1] - y) < 2.2)
            o = np.argsort(ang[m])
            r = np.interp(grid, ang[m][o], np.hypot(p[m, 0] - c[0], p[m, 2] - c[2])[o], period=2 * np.pi)
            r = ndimage.gaussian_filter1d(r, 2, mode="wrap")
            xz = np.c_[np.sin(grid) * r, np.cos(grid) * r]
            arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(xz, axis=0), axis=1))]
            table.append(arc - np.interp(0, grid, arc))
            half.append(arc[-1] / 4)
        table, width = np.array(table), float(np.median(half))
        ri = np.clip((p[:, 1] - rows[0]) / (rows[1] - rows[0]), 0, len(rows) - 1.001)
        i0 = ri.astype(int)
        gi = np.clip((ang + np.pi) / (grid[1] - grid[0]), 0, 95.999)
        g0 = gi.astype(int)
        look = lambda r: table[r, g0] * (1 - gi + g0) + table[r, g0 + 1] * (gi - g0)
        arc = look(i0) * (1 - ri + i0) + look(np.minimum(i0 + 1, 23)) * (ri - i0)
        # Back panel is measured from the centre of the back.
        full = table[:, -1][i0] - table[:, 0][i0]
        back = np.where(arc >= 0, full / 2 - arc, -full / 2 - arc)
        flat = lambda a: np.where(torso, a, p[:, 0])
        blend = np.clip((p[:, 1] - rows[-1]) / 6, 0, 1)
        front_x = flat(arc) * (1 - blend) + p[:, 0] * blend
        back_x = flat(back) * (1 - blend) + p[:, 0] * blend
        # Same scale both ways, measured down from the shoulder, so prints keep their proportions.
        return front_x / width, back_x / width, (top - p[:, 1]) / width, ang


def _runs(mask, centre):
    """Left and right edge of the piece around the centre column, per row (-1 where empty)."""
    out = np.full((len(mask), 2), -1)
    for r, row in enumerate(mask):
        if row[centre]:
            off = np.where(~row)[0]
            left, right = off[off < centre], off[off > centre]
            out[r] = (left[-1] + 1 if len(left) else 0, right[0] - 1 if len(right) else len(row) - 1)
    return out


def panel(photo, mask):
    """Map a flat photo to a square panel: x in [-1.6,1.6] half-widths, y from -0.2 to 3.0 half-widths below the shoulder."""
    rgb = np.asarray(photo.convert("RGB")).astype(np.float32)
    ys = np.where(mask.any(1))[0]
    low = ys[-1]
    rows = np.arange(int(ys[0] + 0.55 * (low - ys[0])), int(ys[0] + 0.9 * (low - ys[0])))
    # Lower-third width, so arms hanging beside the body don't count as shirt.
    ext = _runs(mask, int(np.median(np.where(mask)[1])))[rows]
    ext = ext[ext[:, 0] >= 0]
    if not len(ext):
        raise ValueError("the outline has no torso")
    wide = ext[:, 1] - ext[:, 0]
    body = ext[wide <= np.percentile(wide, 40)]
    cx, half = body.mean(), np.median(body[:, 1] - body[:, 0]) / 2
    top = ys[0]
    # Outside the cloth, continue with the nearest fabric colour, softened.
    # The outer rim is ignored because soft shadows there can pass for cloth.
    core = ndimage.binary_erosion(mask, iterations=max(8, int(half * 0.08)))
    dist, idx = ndimage.distance_transform_edt(~core, return_indices=True)
    filled = rgb[idx[0], idx[1]]
    cloth = np.median(rgb[core], 0)
    dist = np.maximum(dist - half * 0.12, 0)[..., None]
    filled = np.where(dist > 0, filled * np.exp(-dist / 40) + cloth * (1 - np.exp(-dist / 40)), filled)
    gx = np.linspace(-1.6, 1.6, TEX) * half + cx
    gy = top + np.linspace(-0.2, 3.0, TEX) * half
    yy, xx = np.meshgrid(gy, gx, indexing="ij")
    out = np.stack([ndimage.map_coordinates(filled[..., k], [yy, xx], order=1, mode="nearest") for k in range(3)], -1)
    return out.clip(0, 255).astype(np.uint8), cloth.astype(np.uint8)


def textured_shirt(template, p, front, cloth, back=None):
    """front, cloth: from panel(). back: a panel of the shirt's back, if there is a photo of it."""
    if back is None:
        # No back photo: carry each row's edge colour round, so stripes and blocks continue but prints do not.
        lo, hi = (int((s + 1.6) / 3.2 * TEX) for s in (0.72, 0.92))
        left, right = (np.median(front[:, k], 1).astype(float) for k in (slice(TEX - hi, TEX - lo), slice(lo, hi)))
        rows = (left + right) / 2
        # Only real pattern goes round: seen on both sides, and not just the cloth in shade.
        base = cloth.astype(float)
        shade = np.clip(rows @ base / (base @ base), .55, 1.3)
        shaded = np.linalg.norm(rows - shade[:, None] * base, axis=1) < 28
        differs = np.linalg.norm(rows - base, axis=1)
        agree = np.linalg.norm(left - right, axis=1) < 45
        keep = (np.clip((differs - 35) / 15, 0, 1) * agree * ~shaded)[:, None]
        back = np.repeat((rows * keep + cloth * (1 - keep))[:, None], TEX, 1).astype(np.uint8)
    # Below the sleeves, fade the front into the back so the side seam doesn't show.
    gx, gy = np.linspace(-1.6, 1.6, TEX), np.linspace(-0.2, 3.0, TEX)
    fade = np.clip((abs(gx) - 0.78) / 0.14, 0, 1)[None] * np.clip((gy - 0.6) / 0.25, 0, 1)[:, None]
    fx, bx, y, ang = template.uv(p)
    # Along the shoulders and sleeves the front ends where the cloth turns away, not at one width. Fade there too.
    depth = np.hypot(p[:, 0], p[:, 2]) * np.cos(ang)  # how far in front of the side seam, in cm
    near = depth > -4
    coarse = np.linspace(-1.6, 1.6, 128), np.linspace(-0.2, 3.0, 128)
    ahead = NearestNDInterpolator(np.c_[0.95 * fx, y][near], depth[near])(*np.meshgrid(*coarse))
    turn = np.clip(1.3 - ndimage.gaussian_filter(ahead, 1) / 3, 0, 1) * np.clip((0.75 - coarse[1]) / 0.2, 0, 1)[:, None]
    fade = np.maximum(fade, ndimage.zoom(turn, TEX / 128, order=1))
    front = (front * (1 - fade[..., None]) + back[:, ::-1] * fade[..., None]).astype(np.uint8)
    return wrap(template, p, Image.fromarray(np.concatenate([front, back], 1)), (fx, bx, y, ang))


def wrap(template, p, atlas, uv=None):
    """The shirt's shape p with finished artwork on it: front and back side by side, as textured_shirt() makes it."""
    fx, bx, y, ang = uv or template.uv(p)
    f = template.faces
    is_front = np.cos(ang[f]).mean(1) > 0
    # Split vertices along the side seam so each panel has its own coordinates.
    key = f + np.where(is_front, 0, len(p))[:, None]
    used, inv = np.unique(key, return_inverse=True)
    src, on_back = used % len(p), used >= len(p)
    x = np.where(on_back, bx[src], fx[src])
    u = np.clip((0.95 * x + 1.6) / 3.2, 0.002, 0.998) / 2 + np.where(on_back, 0.5, 0)
    v = 1 - (y[src] + 0.2) / 3.2
    normals = trimesh.Trimesh(p, f, process=False).vertex_normals[src]
    mat = PBRMaterial(baseColorTexture=atlas, metallicFactor=0.0, roughnessFactor=0.95, doubleSided=True, name="cotton")
    return trimesh.Trimesh(p[src], inv.reshape(-1, 3), vertex_normals=normals, process=False,
                           visual=TextureVisuals(uv=np.c_[u, np.clip(v, 0.002, 0.998)], material=mat))


def _tuck(template, v, shirt, gap=0.3, most=2.5):
    """Moves covered skin (cm) inward where it would come through the cloth, as in a tight armpit."""
    n = trimesh.Trimesh(v, template.faces_all, process=False).vertex_normals[template.used]
    room = ((shirt - v[template.used]) * n).sum(1)
    out = v.copy()
    chest = (shirt[:, 1] > np.percentile(shirt[:, 1], 40))[:, None]  # moving skin near the hem would dent the legs
    out[template.used] -= n * np.clip(gap - room, 0, most)[:, None] * chest
    return out


def mannequin(template, v, shirt=None, color=(205, 192, 182, 255)):
    f = template.body_faces
    used, inv = np.unique(f, return_inverse=True)
    normals = trimesh.Trimesh(v, template.faces_all, process=False).vertex_normals[used]
    if shirt is not None:
        v = _tuck(template, v, shirt)
    mat = PBRMaterial(baseColorFactor=color, metallicFactor=0.0, roughnessFactor=0.8, name="mannequin")
    return trimesh.Trimesh(v[used], inv.reshape(-1, 3), vertex_normals=normals, process=False,
                           visual=TextureVisuals(material=mat))


def export_bytes(**meshes):
    """One file with the named pieces, such as body and shirt, or only a shirt."""
    scene = trimesh.Scene()
    for name, m in meshes.items():
        m = m.copy()
        m.apply_scale(0.01)  # metres
        scene.add_geometry(m, node_name=name, geom_name=name)
    return scene.export(file_type="glb", include_normals=True)


def artwork(glb, piece="shirt"):
    """The finished artwork inside a file from export_bytes(), and any notes saved with it."""
    mesh = trimesh.load(io.BytesIO(glb), file_type="glb", process=False).geometry[piece]
    return mesh.visual.material.baseColorTexture.convert("RGB"), mesh.metadata


def export(path, body, shirt):
    path.write_bytes(export_bytes(body=body, shirt=shirt))
    return path.stat().st_size / 1e6
