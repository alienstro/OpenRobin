#!/usr/bin/env python3
"""Make the app icon: the robin on a Marker navy tile on the Apple icon grid (ADR 0011).

Run: python3 scripts/make-app-icon.py   (needs Pillow: pip install pillow)
It writes build/icon.png (1024 px, Mac) and build/icons/512x512.png (Linux).
The robin is src/renderer/assets/mascot/robin-idle.png. Commit the output; CI does not run this.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ROBIN = ROOT / "src/renderer/assets/mascot/robin-idle.png"
MAC_OUT = ROOT / "build/icon.png"
# The hicolor theme has no 1024x1024 folder, and packaging/aur/PKGBUILD installs the 512 px file.
LINUX_OUT = ROOT / "build/icons/512x512.png"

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


def main() -> None:
    # The Apple template shadow: black at 30 %, 10 px down, 10 px blur.
    shadow = rounded_tile((0, 0, 0, 77)).filter(ImageFilter.GaussianBlur(10))
    icon = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    icon.alpha_composite(shadow, (0, 10))
    icon.alpha_composite(rounded_tile(PEN))

    robin = Image.open(ROBIN).convert("RGBA")
    # The file has faint alpha noise around the bird. Crop to the solid pixels.
    robin = robin.crop(robin.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())
    scale = ROBIN_SIZE / max(robin.size)
    robin = robin.resize((round(robin.width * scale), round(robin.height * scale)), Image.LANCZOS)
    icon.alpha_composite(robin, ((SIZE - robin.width) // 2, (SIZE - robin.height) // 2))

    icon.save(MAC_OUT, optimize=True)
    LINUX_OUT.parent.mkdir(exist_ok=True)
    icon.resize((512, 512), Image.LANCZOS).save(LINUX_OUT, optimize=True)
    print(f"wrote {MAC_OUT} and {LINUX_OUT}")


if __name__ == "__main__":
    main()
