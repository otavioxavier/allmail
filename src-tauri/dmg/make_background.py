"""Gera o fundo ASCII do DMG (660x400 pt, renderizado @2x). Uso: python3 -I make_background.py"""
import math, os
from PIL import Image, ImageDraw, ImageFont

W, H, S = 660, 400, 2
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "background.png")
FONT = "/System/Library/Fonts/Menlo.ttc"
CW, CH = 8, 14                      # célula em pontos
RAMP = " .·:-=+*#%@"
APP, APPS = (180, 190), (480, 190)  # centros dos ícones

bg, fg = (24, 24, 24), (235, 235, 235)

def field(x, y):
    # ondas sobrepostas (interferência) -> relevo contínuo de caracteres
    u, v = x / W, y / H
    a = math.sin(u * 9 + v * 4 + math.sin(v * 5 + u * 2) * 1.6)
    b = math.sin(u * 5 - v * 7 + 1.3)
    c = math.cos(math.hypot(u - 0.5, (v - 0.55) * 1.5) * 14)
    return 0.5 + 0.22 * a + 0.16 * b + 0.12 * c

def mask(x, y):
    # abre espaço em volta dos ícones e das bordas
    m = 1.0
    for cx, cy in (APP, APPS):
        d = math.hypot(x - cx, (y - cy) * 1.1)
        m *= min(1.0, max(0.0, (d - 62) / 50))
    edge = min(x, W - x, y, H - y) / 40
    m *= min(1.0, max(0.0, (abs(y - 341) - 14) / 20))
    m *= min(1.0, max(0.0, (abs(y - 190) - 9) / 18)) if 270 < x < 390 else 1.0
    return m * min(1.0, edge)

img = Image.new("RGB", (W * S, H * S), bg)
d = ImageDraw.Draw(img)
font = ImageFont.truetype(FONT, 11 * S)
for gy in range(0, H // CH + 1):
    for gx in range(0, W // CW + 1):
        x, y = gx * CW + CW / 2, gy * CH + CH / 2
        t = max(0.0, min(1.0, field(x, y))) * mask(x, y)
        ch = RAMP[int(t * (len(RAMP) - 1))]
        if ch == " ":
            continue
        a = 0.07 + 0.43 * t
        col = tuple(int(bg[i] + (fg[i] - bg[i]) * a) for i in range(3))
        d.text((gx * CW * S, gy * CH * S), ch, font=font, fill=col)

# seta ASCII entre os ícones + legenda
f2 = ImageFont.truetype(FONT, 15 * S)
arrow = ">>>>>>"
aw = d.textlength(arrow, font=f2)
d.text(((W * S - aw) / 2, APP[1] * S - 9 * S), arrow, font=f2, fill=(150, 150, 150))
cap = "drag AllMail into Applications"
f3 = ImageFont.truetype(FONT, 12 * S)
cw_ = d.textlength(cap, font=f3)
d.text(((W * S - cw_) / 2, 335 * S), cap, font=f3, fill=(170, 170, 170))

img.save(OUT, dpi=(72 * S, 72 * S))
# versão 1x (usada no DMG: a de 2x/144dpi fazia a janela fechar ao arrastar)
OUT1 = OUT.replace("background.png", "background-1x.png")
img.resize((W, H), Image.LANCZOS).save(OUT1)
print(OUT, OUT1)
