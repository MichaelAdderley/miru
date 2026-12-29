"""Fit the MHR body model (Apache 2.0) to tape measurements. Units: cm and kg."""
from pathlib import Path

import numpy as np
import torch
from mhr import MHR
from scipy.spatial import ConvexHull

HERE = Path(__file__).parent
N_ID, N_POSE, N_FACE = 45, 204, 72
# Bone-length and width controls that a tape measurement can plausibly affect.
SCALES = [139, 140, 141, 142, 143, 146, 147, 148, 149, 150]
DENSITY = 1.0  # kg per litre, whole body including lungs
KEYS = ("height", "weight", "chest", "waist", "hips")


class Body:
    def __init__(self):
        self.model = MHR.from_files(folder=HERE / "assets", device=torch.device("cpu"), lod=1) \
            if "folder" in MHR.from_files.__code__.co_varnames else MHR.from_files(device=torch.device("cpu"), lod=1)
        for p in self.model.parameters():
            p.requires_grad_(False)
        rig = np.load(HERE / "assets/rig.npz")
        self.names = [str(n) for n in rig["joint_names"]]
        self.faces = self.model.character_torch.mesh.faces.long()
        lbs = self.model.character_torch.linear_blend_skinning
        w, idx = lbs.skin_weights, lbs.skin_indices.long()
        self.main_joint = idx.gather(1, w.argmax(1, keepdim=True))[:, 0].numpy()

        def verts(pred):
            js = [i for i, n in enumerate(self.names) if pred(n)]
            return np.isin(self.main_joint, js)

        arm = verts(lambda n: any(k in n for k in ("uparm", "lowarm", "wrist", "thumb", "index", "middle", "ring", "pinky")))
        head = verts(lambda n: any(k in n for k in ("neck", "head", "jaw", "eye", "teeth", "tongue")))
        left = verts(lambda n: n.startswith("l_upleg"))
        f = self.faces.numpy()
        edges = np.unique(np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1), axis=0)
        torso = ~(arm | head)
        self.torso_edges = torch.from_numpy(edges[torso[edges].all(1)])
        self.leg_edges = torch.from_numpy(edges[left[edges].all(1)])
        self.all_edges = torch.from_numpy(edges[(~head)[edges].all(1)])
        self._landmarks()

    def _landmarks(self):
        """Skin points a person can find with a tape. The mesh is shared, so one vertex works for every body."""
        with torch.no_grad():
            v, s = self.forward(torch.zeros(1, N_ID), torch.zeros(1, len(SCALES)))
        v, at = v[0].numpy(), lambda n: s[0, self.names.index(n), :3].numpy()
        hip = at("l_upleg")[1]
        mid = np.where((abs(v[:, 0]) < 0.6) & (v[:, 1] > hip - 25) & (v[:, 1] < hip + 5))[0]
        self.crotch = int(mid[np.argmin(v[mid, 1])])
        # Bony tip: about 2 cm outside the joint centre, on top, where the shoulder starts to drop.
        self.tips = []
        for name, out in (("l_uparm", 2.2), ("r_uparm", -2.2)):
            j = at(name)
            d = np.hypot(v[:, 0] - j[0] - out, v[:, 2] - j[2]) + np.where(v[:, 1] > j[1] + 2, 0, 99)
            self.tips.append(int(np.argmin(d)))

    def shoulder_tape(self, v):
        """Tape across the upper back, from one bony shoulder tip to the other."""
        x = v.detach()
        l, r = x[self.tips[0]], x[self.tips[1]]
        a, b = x[self.all_edges[:, 0]], x[self.all_edges[:, 1]]
        y = (l[1] + r[1]) / 2 - 0.5
        hit = (a[:, 1] - y) * (b[:, 1] - y) < 0
        a, b = a[hit], b[hit]
        p = (a + ((y - a[:, 1]) / (b[:, 1] - a[:, 1]))[:, None] * (b - a))[:, [0, 2]].numpy()
        l, r = l[[0, 2]].numpy(), r[[0, 2]].numpy()
        line = l[1] + (p[:, 0] - l[0]) / (r[0] - l[0]) * (r[1] - l[1])
        behind = p[(p[:, 1] < line) & (p[:, 0] > min(l[0], r[0])) & (p[:, 0] < max(l[0], r[0]))]
        ring = np.vstack([l, r, behind])
        ring = ring[ConvexHull(ring).vertices]
        return float(np.linalg.norm(ring - np.roll(ring, 1, 0), axis=1).sum() - np.linalg.norm(l - r))

    def joint(self, state, name):
        return state[:, self.names.index(name), :3]

    def forward(self, identity, scales):
        b = identity.shape[0]
        pose = torch.zeros(b, N_POSE)
        pose = pose.index_copy(1, torch.tensor(SCALES), scales)
        return self.model(identity, pose, torch.zeros(b, N_FACE), apply_correctives=False)

    def girth(self, v, edges, y):
        """Tape-style girth: perimeter of the convex outline of a horizontal slice."""
        a, b = v[edges[:, 0]], v[edges[:, 1]]
        hit = (a[:, 1] - y) * (b[:, 1] - y) < 0
        a, b = a[hit], b[hit]
        if len(a) < 6:
            return v.new_zeros(())
        t = ((y - a[:, 1]) / (b[:, 1] - a[:, 1]))[:, None]
        p = (a + t * (b - a))[:, [0, 2]]
        ring = p[torch.from_numpy(ConvexHull(p.detach().numpy()).vertices.astype(np.int64))]
        return (ring - ring.roll(1, 0)).norm(dim=1).sum()

    def find_levels(self, v, s):
        """Heights of the chest, waist and hip lines on this body."""
        with torch.no_grad():
            hip_y = self.joint(s, "l_upleg")[0, 1].item()
            arm_y = self.joint(s, "l_uparm")[0, 1].item()
            span = arm_y - hip_y

            def scan(lo, hi, pick):
                ys = np.linspace(hip_y + lo * span, hip_y + hi * span, 14)
                return ys[pick([self.girth(v, self.torso_edges, y).item() for y in ys])]

            return dict(hips=scan(-0.25, 0.10, np.argmax), waist=scan(0.22, 0.55, np.argmin),
                        chest=scan(0.62, 0.80, np.argmax), thigh=v[self.crotch, 1].item() - 2.5)

    def measure(self, v, s, levels=None, checks=True):
        """Measurements for one body: v (V,3), s (1,J,8). checks: also those never used for fitting."""
        lv = levels or self.find_levels(v, s)
        f = v[self.faces]
        litres = (f[:, 0] * torch.linalg.cross(f[:, 1], f[:, 2])).sum(1).sum().abs() / 6000
        out = {k: self.girth(v, self.torso_edges, lv[k]) for k in ("chest", "waist", "hips")}
        out["height"] = v[:, 1].max() - v[:, 1].min()
        out["weight"] = litres * DENSITY
        if checks:
            out["thigh"] = self.girth(v, self.leg_edges, lv["thigh"])
            out["shoulders"] = v.new_tensor(self.shoulder_tape(v))
        return out

    def fit(self, targets, steps=220, prior=0.02):
        """Fit a batch of people. targets: list of dicts with KEYS. Returns vertices, states, parameters."""
        b = len(targets)
        identity = torch.zeros(b, N_ID, requires_grad=True)
        scales = torch.zeros(b, len(SCALES), requires_grad=True)
        opt = torch.optim.Adam([{"params": [identity], "lr": 0.06}, {"params": [scales], "lr": 0.008}])
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, steps, eta_min=1e-3)
        levels = [None] * b
        for step in range(steps):
            v, s = self.forward(identity, scales)
            loss = prior * identity.square().mean() * b + 8 * prior * scales.square().mean() * b
            for i, target in enumerate(targets):
                if step % 15 == 0:
                    levels[i] = self.find_levels(v[i], s[i:i + 1])
                got = self.measure(v[i], s[i:i + 1], levels[i], checks=False)
                loss = loss + sum((60 * (got[k] / target[k] - 1)).square() for k in KEYS) / 10
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
        with torch.no_grad():
            v, s = self.forward(identity, scales)
        return v, s, identity.detach(), scales.detach()
