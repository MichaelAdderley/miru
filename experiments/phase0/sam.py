"""Shirt masks from SAM 2.1 tiny (Meta, Apache 2.0), prompted with points on the chest."""
from functools import cache
from pathlib import Path
import numpy as np
import torch
from PIL import Image
from transformers import Sam2Model

SIDE = 1024
DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"


@cache
def _model():
    return Sam2Model.from_pretrained(Path(__file__).parent / "assets/sam2.1-hiera-tiny", local_files_only=True).to(DEVICE).eval()


@torch.no_grad()
def embed(photo):
    a = np.asarray(photo.convert("RGB").resize((SIDE, SIDE), Image.BILINEAR)).astype(np.float32) / 255
    a = (a - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    x = torch.from_numpy(a.astype(np.float32)).permute(2, 0, 1)[None].to(DEVICE)
    return _model().get_image_embeddings(x)


@torch.no_grad()
def masks(embedding, points, labels=None):
    """points: [(x, y)] as fractions of the photo. Returns three 256x256 masks (logits) and their scores."""
    p = torch.tensor([[[[x * SIDE, y * SIDE] for x, y in points]]], dtype=torch.float32, device=DEVICE)
    l = torch.tensor([[labels or [1] * len(points)]], dtype=torch.int32, device=DEVICE)
    o = _model()(image_embeddings=embedding, input_points=p, input_labels=l, multimask_output=True)
    return o.pred_masks[0, 0].float().cpu().numpy(), o.iou_scores[0, 0].float().cpu().numpy()
