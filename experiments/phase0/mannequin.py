"""Turns a fitted body into the faceless display mannequin from the design, with its arms down. Clothes follow the arms."""
import numpy as np
import scipy.sparse as sp
import torch
from scipy.spatial import cKDTree

from body import N_FACE, N_POSE, SCALES

# Pose controls for the shoulders, elbows and wrists.
ARMS = [34, 35, 36, 44, 45, 46, 51, 52, 60, 61, 31, 32, 41, 42]
HEAD = ("head", "jaw", "eye", "tongue", "teeth")
ARM = ("uparm", "lowarm", "wrist", "thumb", "index", "middle", "ring", "pinky")
EGG = np.array([7.9, 13.3, 10.0])  # cm from the middle: across, up, and front to back


def _ramp(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _neighbours(faces, n):
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    a = sp.coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr()
    a.data[:] = 1
    return a, sp.diags(1 / np.maximum(np.asarray(a.sum(1)).ravel(), 1)) @ a


def faceless(B, v):
    """A smooth egg in place of the head. Returns the points, and the faces without eyes and teeth."""
    faces = B.faces.numpy()
    links, average = _neighbours(faces, len(v))
    _, part = sp.csgraph.connected_components(links)
    faces = faces[(part == np.bincount(part).argmax())[faces].all(1)]
    head = np.array([any(k in B.names[j] for k in HEAD) for j in B.main_joint])
    top = v[head, 1].max()
    front = v[head & (v[:, 1] > top - 14), 2]
    middle = np.array([0, top - EGG[1] + 0.2, (front.min() + front.max()) / 2 - 0.6])
    # Irons out the eyelids, lips and ears first, so nothing is folded under the egg.
    for _ in range(60):
        v = np.where(head[:, None], average @ v, v)
    d = v - middle
    k = d / np.linalg.norm(d, axis=1, keepdims=True)
    low = np.clip(-k[:, 1:2], 0, 1) ** 2
    narrow = np.concatenate([1 - 0.2 * low, 1 + 0 * low, 1 - 0.12 * low], 1)
    egg = middle + k * EGG * narrow / np.linalg.norm(k, axis=1, keepdims=True)
    # The chin is replaced lower down than the nape.
    ahead, chin = _ramp(d[:, 2:3], -8, 4), middle[1] - EGG[1]
    w = _ramp(v[:, 1:2], chin - 0.6 + 5 * (1 - ahead), chin + 1.6 + 8 * (1 - ahead))
    v = v * (1 - w) + egg * w
    neck = _ramp(v[:, 1:2], chin - 7, chin - 1) * (1 - _ramp(v[:, 1:2], chin + 7, chin + 11))
    for _ in range(14):
        v = v + 0.6 * neck * (average @ v - v)
    return v, faces


def _matrices(state):
    """Joint states (move, turn, scale) as 4 x 4 matrices."""
    s = state[0].numpy().astype(float)
    x, y, z, w = (s[:, 3:7] / np.linalg.norm(s[:, 3:7], axis=1, keepdims=True)).T
    turn = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]).transpose(2, 0, 1)
    m = np.tile(np.eye(4), (len(s), 1, 1))
    m[:, :3, :3], m[:, :3, 3] = turn * s[:, 7][:, None, None], s[:, :3]
    return m


class ArmsDown:
    """Lowers the arms of one body, and moves whatever is worn on it the same way."""

    def __init__(self, B, v, identity, scales, floor, wrist=(34.0, 84.0, 3.0)):
        """`v` stands on the ground, which is `floor` cm above the model's own zero."""
        joint = {n: B.names.index(n) for n in ("l_wrist", "r_wrist")}
        goal = {"l_wrist": np.array(wrist), "r_wrist": np.array(wrist) * [-1, 1, 1]}
        x = torch.zeros(len(ARMS), requires_grad=True)

        def state():
            pose = torch.zeros(1, N_POSE)
            pose[0, SCALES] = scales
            return B.model(identity[None], pose.index_copy(1, torch.tensor(ARMS), x[None]), torch.zeros(1, N_FACE), apply_correctives=False)[1]

        with torch.no_grad():
            before = _matrices(state())
        opt = torch.optim.Adam([x], lr=0.05)
        for _ in range(140):
            s = state()
            loss = sum(((s[0, joint[k], :3] - torch.tensor(g + [0, floor, 0], dtype=torch.float32)) ** 2).sum() for k, g in goal.items()) / 50
            loss = loss + 0.6 * (x ** 2).sum() + 6 * (x[-4:] ** 2).sum()
            opt.zero_grad()
            loss.backward()
            opt.step()
        with torch.no_grad():
            after = _matrices(state())
        shift = np.eye(4)
        shift[1, 3] = floor
        self.move = np.linalg.inv(shift) @ after @ np.linalg.inv(before) @ shift
        skinning = B.model.character_torch.linear_blend_skinning
        self.weights = np.zeros((len(v), len(B.names)))
        np.add.at(self.weights, (np.arange(len(v))[:, None], skinning.skin_indices.long().numpy()), skinning.skin_weights.numpy())
        self.arm = self.weights[:, [any(k in n for k in ARM) for n in B.names]].sum(1)
        self.v = v

    def __call__(self, p, sleeve=None, pit=0.0, near=16):
        """`sleeve` is 0 on the body of a garment and 1 on its sleeves, so cloth beside an arm doesn't follow it.
        The garment stays put below the armpits (`pit`) and around the collar, because its size is measured there."""
        if sleeve is None:
            _, i = cKDTree(self.v).query(p)
            w = self.weights[i]
        else:
            w = 0
            for side, share in ((self.arm > 0.5, sleeve), (self.arm <= 0.5, 1 - sleeve)):
                d, i = cKDTree(self.v[side]).query(p, k=near)
                pull = 1 / (d + 0.5) ** 2
                w = w + share[:, None] * (self.weights[side][i] * (pull / pull.sum(1, keepdims=True))[:, :, None]).sum(1)
        m = np.einsum("pj,jab->pab", w / w.sum(1, keepdims=True), self.move)
        moved = np.einsum("pab,pb->pa", m[:, :3, :3], p) + m[:, :3, 3]
        if sleeve is None:
            return moved
        loose = _ramp(p[:, 1], pit, pit + 9) * _ramp(abs(p[:, 0]), 9, 17)
        loose = np.maximum(loose, _ramp(sleeve, 0.02, 0.5))
        return p + (moved - p) * loose[:, None]
