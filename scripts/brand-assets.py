"""Makes every logo file of the app from scripts/nukhbawi-logo.png: the document logo, the sign-in logo,
the favicon and the installable-site icons. The logo keeps its transparent background everywhere.
Run from the project root: python scripts/brand-assets.py
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
logo = Image.open(ROOT / 'scripts' / 'nukhbawi-logo.png').convert('RGBA')
logo = logo.crop(logo.getchannel('A').getbbox())


def fit(width: int) -> Image.Image:
    return logo.resize((width, round(logo.height * width / logo.width)), Image.LANCZOS)


def square(size: int, share: float) -> Image.Image:
    # Maskable icons must keep the logo inside the central safe zone, hence the smaller share.
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    mark = fit(round(size * share))
    canvas.alpha_composite(mark, ((size - mark.width) // 2, (size - mark.height) // 2))
    return canvas


fit(800).save(ROOT / 'public' / 'branding' / 'nukhbawi.png', optimize=True)
fit(320).save(ROOT / 'src' / 'features' / 'auth' / 'nukhbawi-logo.png', optimize=True)
square(64, .96).save(ROOT / 'public' / 'favicon.png', optimize=True)
icons = ROOT / 'public' / 'icons'
icons.mkdir(exist_ok=True)
square(192, .9).save(icons / 'icon-192.png', optimize=True)
square(512, .9).save(icons / 'icon-512.png', optimize=True)
square(512, .7).save(icons / 'icon-maskable-512.png', optimize=True)
square(180, .9).save(icons / 'apple-touch-icon.png', optimize=True)
print('brand assets written')
