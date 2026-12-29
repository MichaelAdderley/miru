"""Small software renderer, for lining a photo up with a shape and for contact sheets. No graphics card needed."""
import numpy as np


def raster(uvz, faces, size, dense=1.6):
    """uvz: x, y in pixels and distance (small is near). Returns the nearest face at each pixel (-1 for none), its distance, and where on the face."""
    t = uvz[faces]
    ab, ac = t[:, 1, :2] - t[:, 0, :2], t[:, 2, :2] - t[:, 0, :2]
    front = ab[:, 0] * ac[:, 1] - ab[:, 1] * ac[:, 0] < 0  # the back of a surface never shows, so thin walls can't leak through
    e = np.maximum(np.linalg.norm(t[:, 1, :2] - t[:, 0, :2], axis=1), np.linalg.norm(t[:, 2, :2] - t[:, 0, :2], axis=1))
    e = np.maximum(e, np.linalg.norm(t[:, 2, :2] - t[:, 1, :2], axis=1))
    n = np.clip(np.ceil(e * dense), 1, 400).astype(int)
    depth, face, bary = np.full(size * size, np.inf), np.full(size * size, -1), np.zeros((size * size, 3), np.float32)
    for k in np.unique(n):
        a, b = np.meshgrid(np.arange(k + 1), np.arange(k + 1))
        ok = a + b <= k
        w = np.stack([a[ok], b[ok], k - a[ok] - b[ok]], 1) / k
        ids = np.where((n == k) & front)[0]
        if not len(ids):
            continue
        for part in np.array_split(ids, max(1, len(ids) * len(w) // 3000000)):
            p = np.einsum("wk,fkd->fwd", w, t[part])
            x, y = np.round(p[..., 0]).astype(int), np.round(p[..., 1]).astype(int)
            good = (x >= 0) & (y >= 0) & (x < size) & (y < size)
            px, z = (y * size + x)[good], p[..., 2][good]
            f, q = np.broadcast_to(part[:, None], good.shape)[good], np.broadcast_to(w, (*good.shape, 3))[good]
            o = np.argsort(-z)  # nearest is written last
            px, z, f, q = px[o], z[o], f[o], q[o]
            first = np.full(size * size, -1); first[px] = np.arange(len(px))
            at = np.where(first >= 0)[0]; i = first[at]
            win = z[i] < depth[at]
            depth[at[win]], face[at[win]], bary[at[win]] = z[i[win]], f[i[win]], q[i[win]]
    return face.reshape(size, size), depth.reshape(size, size), bary.reshape(size, size, 3)


def turn(yaw, pitch):
    """Camera axes (right, down, away) for a view from yaw degrees round and pitch degrees up. Yaw 0 looks at +z."""
    a, b = np.radians([yaw, pitch])
    away = -np.array([np.sin(a) * np.cos(b), np.sin(b), np.cos(a) * np.cos(b)])
    right = np.array([np.cos(a), 0, -np.sin(a)])
    return np.stack([right, np.cross(away, right), away])


def picture(v, faces, yaw, pitch, size=240, colors=None, zoom=.92, box=None):
    """A plain shaded picture. colors: per vertex, 0 to 255."""
    R = turn(yaw, pitch)
    c = (v.max(0) + v.min(0)) / 2 if box is None else box[0]
    s = zoom * size / (np.linalg.norm(np.ptp(v, axis=0)) if box is None else box[1])
    q = (v - c) @ R.T * s
    q[:, :2] += size / 2
    face, _, bary = raster(q, faces, size)
    n = np.cross(v[faces[:, 1]] - v[faces[:, 0]], v[faces[:, 2]] - v[faces[:, 0]])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    light = np.array([.35, .8, .5]) / np.linalg.norm([.35, .8, .5])
    shade = .55 + .3 * (n @ light) + .2 * np.abs(n @ R[2])
    out = np.full((size, size, 3), 246.)
    hit = face >= 0
    base = np.full((hit.sum(), 3), 190.) if colors is None else np.einsum("pk,pkc->pc", bary[hit], colors[faces[face[hit]]].astype(float))
    out[hit] = base * shade[face[hit]][:, None]
    return out.clip(0, 255).astype(np.uint8)
