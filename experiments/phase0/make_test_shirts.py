"""Draw ten stand-in product photos. These only test the pipeline; they are not real shirts."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).parent / "out/photos"
W, H = 1000, 1100
# Proportions of a real medium tee: about 51 cm wide and 72 cm long.
SHAPE = [(395, 150), (300, 180), (60, 420), (165, 540), (245, 480), (240, 870), (760, 870), (755, 480),
         (835, 540), (940, 420), (700, 180), (605, 150), (565, 195), (500, 210), (435, 195)]


def font(size):
    for f in ("/System/Library/Fonts/Supplemental/Arial Black.ttf", "/System/Library/Fonts/Helvetica.ttc"):
        if Path(f).exists():
            return ImageFont.truetype(f, size)
    return ImageFont.load_default(size)


def art(d, kind):
    if kind == "logo":
        d.ellipse((585, 330, 645, 390), fill="#D8402B")
    elif kind == "text":
        d.text((500, 430), "FIT", font=font(150), fill="#F4EFE6", anchor="mm")
        d.text((500, 560), "CHECK", font=font(92), fill="#E3A93B", anchor="mm")
    elif kind == "graphic":
        d.ellipse((355, 330, 645, 620), fill="#E9B44C")
        d.polygon([(355, 560), (470, 410), (545, 510), (590, 455), (645, 560), (600, 610), (400, 610)], fill="#1F4E5F")
    elif kind == "stripes":
        for y in range(180, 1010, 62):
            d.rectangle((0, y, W, y + 26), fill="#22365C")
    elif kind == "block":
        d.rectangle((0, 560, W, H), fill="#7C3B2E")
    elif kind == "check":
        for i in range(4):
            for j in range(4):
                d.rectangle((380 + i * 60, 340 + j * 60, 440 + i * 60, 400 + j * 60), fill="#111111" if (i + j) % 2 else "#FFFFFF")


SHIRTS = [("plain-black", "#1D1D1F", None), ("plain-white", "#F7F6F3", None), ("small-logo", "#9FB0A2", "logo"),
          ("large-text", "#2B3A55", "text"), ("large-graphic", "#EFE3CF", "graphic"), ("stripes", "#F0ECE2", "stripes"),
          ("colour-block", "#D9A08B", "block"), ("check-print", "#C9CED6", "check"), ("plain-red", "#B3282D", None),
          ("pale-grey-logo", "#DADADC", "logo")]


def draw(colour, kind, seed):
    rng = np.random.default_rng(seed)
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).polygon(SHAPE, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(5)).point(lambda p: 255 if p > 127 else 0)
    cloth = Image.new("RGB", (W, H), colour)
    art(ImageDraw.Draw(cloth), kind)
    fold = Image.fromarray((rng.random((14, 10)) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)
    shade = 0.90 + 0.13 * np.asarray(fold)[..., None] / 255
    cloth = Image.fromarray((np.asarray(cloth) * shade).clip(0, 255).astype(np.uint8))
    page = Image.new("RGB", (W, H), "#F1F0EE")
    shadow = Image.new("L", (W, H), 0)
    shadow.paste(70, (8, 14), mask)
    page.paste(Image.new("RGB", (W, H), "#6F6A66"), (0, 0), shadow.filter(ImageFilter.GaussianBlur(14)))
    page.paste(cloth, (0, 0), mask)
    page = page.rotate(float(rng.uniform(-1.5, 1.5)), Image.BICUBIC, fillcolor="#F1F0EE")
    noisy = np.asarray(page).astype(float) + rng.normal(0, 2.5, (H, W, 3))
    return Image.fromarray(noisy.clip(0, 255).astype(np.uint8))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for i, (name, colour, kind) in enumerate(SHIRTS):
        draw(colour, kind, i).save(OUT / f"{name}.png")
    print(len(SHIRTS), "photos in", OUT)
