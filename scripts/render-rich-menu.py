#!/usr/bin/env python3
"""
Draws the two LINE rich menus (the big buttons under the chat) in the app's sticker style:
cream background, soft tinted tiles, a sticker and a 粉圓 (Huninn) label per tile.

Usage: python3 scripts/render-rich-menu.py path/to/Huninn-Regular.ttf path/to/icons
  icons: a folder with the 512px sticker PNGs (care/*.png and ui/*.png from the icon pack).
Writes backend/assets/richmenu/{guardian,caregiver}.jpg (2500×1686, under LINE's 1 MB limit).
The tap areas in backend/src/modules/line/rich-menu.ts follow the same 3×2 grid.
"""
import os, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'backend/assets/richmenu')
W, H = 2500, 1686
MARGIN, GAP, RADIUS = 44, 32, 72
PAPER = (253, 249, 234)
INK = (99, 58, 40)
TINT = {
    'sun': (254, 241, 190), 'ok': (227, 242, 224), 'sky': (224, 236, 253),
    'peach': (254, 228, 205), 'well': (249, 237, 217), 'sunMid': (253, 230, 157),
}

# label, sticker, tint — in reading order, 3 per row. Keep in step with rich-menu.ts.
MENUS = {
    'guardian': [
        ('首頁', 'ui/01-home', 'well'), ('今日日誌', 'ui/02-journal', 'sun'), ('用品交接', 'ui/03-handoff', 'sky'),
        ('臨托・延托', 'ui/06-calendar', 'peach'), ('月曆月報', 'care/10-growth', 'ok'), ('帳單', 'ui/04-billing', 'sun'),
    ],
    'caregiver': [
        ('記錄', 'ui/05-add', 'sunMid'), ('今日日誌', 'ui/02-journal', 'sun'), ('用品交接', 'ui/03-handoff', 'sky'),
        ('臨托・延托', 'ui/06-calendar', 'peach'), ('孩子們', 'ui/01-home', 'well'), ('帳單', 'ui/04-billing', 'ok'),
    ],
}

def render(name, tiles, font_path, icons):
    im = Image.new('RGB', (W, H), PAPER)
    d = ImageDraw.Draw(im)
    font = ImageFont.truetype(font_path, 124)
    tw = (W - 2 * MARGIN - 2 * GAP) / 3
    th = (H - 2 * MARGIN - GAP) / 2
    for i, (label, icon, tint) in enumerate(tiles):
        x0 = MARGIN + (i % 3) * (tw + GAP)
        y0 = MARGIN + (i // 3) * (th + GAP)
        d.rounded_rectangle((x0, y0, x0 + tw, y0 + th), RADIUS, fill=TINT[tint])
        st = Image.open(os.path.join(icons, icon + '.png')).convert('RGBA')
        bbox = st.getbbox()
        st = st.crop(bbox)
        side = 430
        scale = side / max(st.size)
        st = st.resize((round(st.size[0] * scale), round(st.size[1] * scale)), Image.LANCZOS)
        im.paste(st, (round(x0 + (tw - st.size[0]) / 2), round(y0 + 90 + (side - st.size[1]) / 2)), st)
        lw = d.textlength(label, font=font)
        # Huninn has one weight; a thin stroke gives labels the weight of the app's titles.
        d.text((x0 + (tw - lw) / 2, y0 + th - 220), label, font=font, fill=INK, stroke_width=3, stroke_fill=INK)
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f'{name}.jpg')
    im.save(path, quality=88, optimize=True)
    print(path, os.path.getsize(path) // 1024, 'KB')

if __name__ == '__main__':
    for name, tiles in MENUS.items():
        render(name, tiles, sys.argv[1], sys.argv[2])
