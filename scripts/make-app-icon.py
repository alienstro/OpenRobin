#!/usr/bin/env python3
"""Make the app icon and the tray pictures from the robin (ADR 0011).

Run: python3 scripts/make-app-icon.py   (needs Pillow: pip install pillow)
It writes build/icon.png (1024 px, Mac), build/icons/512x512.png (Linux),
resources/trayTemplate.png and @2x (the menu bar), and resources/tray.png (Linux tray, drag icon).
The robin is src/renderer/assets/mascot/robin-idle.png. Commit the output; CI does not run this.
"""

from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ROBIN = ROOT / "src/renderer/assets/mascot/robin-idle.png"
MAC_OUT = ROOT / "build/icon.png"
# The hicolor theme has no 1024x1024 folder, and packaging/aur/PKGBUILD installs the 512 px file.
LINUX_OUT = ROOT / "build/icons/512x512.png"
RES = ROOT / "resources"
# The menu bar size in px, and how far to thicken the dark lines of the robin before the shrink,
# so that each line is about 1 to 1.5 px wide at that size.
TEMPLATES = {"trayTemplate.png": (18, 9), "trayTemplate@2x.png": (36, 5)}

SIZE = 1024
# Apple macOS icon grid at 1024 px: an 824 px tile, 100 px inset, about 185 px corners.
TILE, INSET, RADIUS = 824, 100, 185
PEN = (0x1D, 0x3F, 0x8F, 255)  # --pen in src/renderer/tokens.css
ROBIN_SIZE = 620  # the longer side of the robin in px
SS = 4  # draw the tile 4x larger, then shrink it, for smooth edges


def rounded_tile(fill: tuple[int, int, int, int]) -> Image.Image:
    big = Image.new("RGBA", (SIZE * SS, SIZE * SS), (0, 0, 0, 0))
    box = [INSET * SS, INSET * SS, (INSET + TILE) * SS - 1, (INSET + TILE) * SS - 1]
    ImageDraw.Draw(big).rounded_rectangle(box, RADIUS * SS, fill=fill)
    return big.resize((SIZE, SIZE), Image.LANCZOS)


def load_robin() -> Image.Image:
    robin = Image.open(ROBIN).convert("RGBA")
    # The file has faint alpha noise around the bird. Crop to the solid pixels.
    return robin.crop(robin.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())


def fit(robin: Image.Image, size: int) -> Image.Image:
    """Scale the robin so that its longer side is size px."""
    scale = size / max(robin.size)
    return robin.resize((round(robin.width * scale), round(robin.height * scale)), Image.LANCZOS)


def centered(picture: Image.Image, size: int) -> Image.Image:
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.alpha_composite(picture, ((size - picture.width) // 2, (size - picture.height) // 2))
    return out


def template(robin: Image.Image, size: int, grow: int) -> Image.Image:
    """The menu bar picture: the dark lines of the robin, black with alpha, for macOS to tint."""
    solid = robin.getchannel("A").point(lambda v: 255 if v > 128 else 0)
    lines = ImageChops.multiply(robin.convert("L").point(lambda v: 255 if v < 64 else 0), solid)
    alpha = fit(lines.filter(ImageFilter.MaxFilter(grow)), size)
    black = Image.new("RGBA", alpha.size, (0, 0, 0, 255))
    black.putalpha(alpha)
    return centered(black, size)


def make_trays(robin: Image.Image) -> None:
    for name, (size, grow) in TEMPLATES.items():
        template(robin, size, grow).save(RES / name, optimize=True)
    # Linux trays show colour, so tray.png is the robin itself. Onboarding drags it too.
    centered(fit(robin, 64), 64).save(RES / "tray.png", optimize=True)
    print(f"wrote {', '.join(TEMPLATES)} and tray.png in {RES}")


def main() -> None:
    # The Apple template shadow: black at 30 %, 10 px down, 10 px blur.
    shadow = rounded_tile((0, 0, 0, 77)).filter(ImageFilter.GaussianBlur(10))
    icon = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    icon.alpha_composite(shadow, (0, 10))
    icon.alpha_composite(rounded_tile(PEN))

    robin = load_robin()
    icon.alpha_composite(centered(fit(robin, ROBIN_SIZE), SIZE))

    icon.save(MAC_OUT, optimize=True)
    LINUX_OUT.parent.mkdir(exist_ok=True)
    icon.resize((512, 512), Image.LANCZOS).save(LINUX_OUT, optimize=True)
    print(f"wrote {MAC_OUT} and {LINUX_OUT}")
    make_trays(robin)


if __name__ == "__main__":
    main()
