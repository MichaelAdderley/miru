"""Photo to 3D shape with TripoSG (MIT). Runs on this Mac's graphics chip.

Not used: its RMBG background remover and FlashVDM decoder, whose licenses limit commercial use. We cut the shoe out ourselves.
The model makes shape only. shoe.py colors it from the photo.
"""
import sys, time, types
from functools import cache
from pathlib import Path

import numpy as np
import torch
import trimesh
from skimage import measure
from PIL import Image

HERE = Path(__file__).parent
DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"


@cache
def _pipe():
    # Only used for type hints there.
    sys.modules.setdefault("omegaconf", types.SimpleNamespace(DictConfig=dict, ListConfig=list))
    sys.path.insert(0, str(HERE / ".tools/triposg/code"))
    # Its code was written for an older diffusers, which had its own copy of this layer.
    from diffusers.models import normalization
    if not hasattr(normalization, "LayerNorm"):
        normalization.LayerNorm = torch.nn.LayerNorm
    from triposg.pipelines.pipeline_triposg import TripoSGPipeline
    import triposg.schedulers.scheduling_rectified_flow  # noqa: F401  named in the model folder, and has to be loaded first
    pipe = TripoSGPipeline.from_pretrained(str(HERE / "assets/triposg"), torch_dtype=torch.float16).to(DEVICE)
    pipe.vae.to(torch.float32)
    pipe.set_progress_bar_config(disable=True)
    return pipe


@torch.no_grad()
def _values(latents, points, size=60000):
    vae = _pipe().vae
    return torch.cat([vae.decode(latents, sampled_points=p[None]).sample[0, :, 0].float().cpu() for p in points.split(size)])


def _surface(latents, coarse=128, fine=256, reach=1.005):
    """Looks everywhere on a coarse grid, then only near the surface on a fine one. Thin walls need the coarse grid to be fairly close."""
    line = torch.linspace(-reach, reach, coarse + 1)
    grid = torch.stack(torch.meshgrid(line, line, line, indexing="ij"), -1).view(-1, 3).to(DEVICE)
    value = _values(latents, grid).view((coarse + 1,) * 3)
    blow = lambda x, k: torch.nn.functional.max_pool3d(x[None, None], k, 1, k // 2)[0, 0]
    p = torch.sigmoid(value)
    # Next to a change of sign, or close enough to the surface that a wall could hide between two grid points.
    near = (blow((value > 0).float(), 3) > 0) & (blow((value <= 0).float(), 3) > 0) | (blow(((p > .02) & (p < .98)).float(), 3) > 0)
    full = torch.nn.functional.interpolate(value[None, None], size=(fine + 1,) * 3, mode="trilinear", align_corners=True)[0, 0]
    pad = torch.nn.functional.interpolate(near[None, None].float(), size=(fine + 1,) * 3, mode="trilinear", align_corners=True)[0, 0] > 0
    idx = pad.nonzero()
    full[pad] = _values(latents, (idx.float() / fine * 2 * reach - reach).to(DEVICE))
    v, f, _, _ = measure.marching_cubes(full.numpy(), 0)
    return trimesh.Trimesh(v / fine * 2 * reach - reach, f[:, ::-1], process=False)


@torch.no_grad()
def draw(photo, seed=1, steps=30, guidance=7.0):
    """The slow part. photo: one shoe on white."""
    pipe = _pipe()
    kept = []
    pipe.vae.decode, real = lambda z, sampled_points: (_ for _ in ()).throw(StopIteration), pipe.vae.decode
    try:
        pipe(photo, num_inference_steps=steps, guidance_scale=guidance, generator=torch.Generator("cpu").manual_seed(seed),
             callback_on_step_end=lambda p, i, s, k: (kept.append(k["latents"]), {})[1])
    except (StopIteration, RuntimeError):
        if len(kept) != steps:
            raise
    finally:
        pipe.vae.decode = real
    return kept[-1].to(torch.float32)


def shape(latents):
    mesh = _surface(latents)
    if mesh.volume < 0:
        mesh.invert()
    parts = mesh.split(only_watertight=False)
    big = max(len(p.faces) for p in parts)
    mesh = trimesh.util.concatenate([p for p in parts if len(p.faces) > .01 * big])
    return mesh, len(parts)


if __name__ == "__main__":
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    t = time.time(); _pipe(); print("load", round(time.time() - t, 1), "s", flush=True)
    for n in sys.argv[3].split(","):
        t, keep = time.time(), out / f"{n}.pt"
        if not keep.exists():
            torch.save(draw(Image.open(src / f"cut-{n}.png").convert("RGB")).cpu(), keep)
        t1 = time.time()
        m, parts = shape(torch.load(keep, weights_only=True).to(DEVICE))
        m.export(out / f"{n}.ply")
        print(n, "draw", round(t1 - t, 1), "s, surface", round(time.time() - t1, 1), "s,", parts, "parts,", len(m.faces), "faces", np.ptp(m.vertices, 0).round(2), "closed", m.is_watertight, flush=True)
