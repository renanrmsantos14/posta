"""Gera as imagens do instalador NSIS (cabeçalho 150x57 e lateral 164x314, BMP 24 bits) com o
envelope do app-icon.svg. Rodar uma vez e versionar o resultado: python3 apps/client/scripts/installer-images.py"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parents[1] / "src-tauri" / "windows"
BG, INK, DOT = (17, 17, 17), (247, 246, 243), (225, 243, 254)
FONT = Path.home() / ".local/share/fonts/Inter-VariableFont_opsz,wght.ttf"


def font(size, weight="SemiBold"):
    try:
        f = ImageFont.truetype(str(FONT), size)
        f.set_variation_by_name(weight)
        return f
    except OSError:  # Inter não instalada: DejaVu, ou a fonte embutida do PIL
        try:
            return ImageFont.truetype("DejaVuSans-Bold.ttf", size)
        except OSError:
            return ImageFont.load_default(size)


def envelope(img, cx, cy, w, scale=4):
    """Desenha o envelope do ícone (coordenadas do SVG 1024) centrado em (cx, cy), largura w."""
    big = Image.new("RGBA", (img.width * scale, img.height * scale), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    k = w * scale / 480
    ox, oy = cx * scale - 512 * k, cy * scale - 520 * k
    p = lambda x, y: (ox + x * k, oy + y * k)
    sw = round(48 * k)
    # O PIL traça a borda por dentro (o SVG, centrada): retângulo expandido em meio traço.
    d.rounded_rectangle([p(248, 344), p(776, 696)], radius=sw // 3, outline=INK, width=sw)
    d.line([p(282, 375), p(512, 544), p(742, 375)], fill=INK, width=sw, joint="curve")
    r = 72 * k
    c = p(752, 368)
    d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=DOT)
    img.paste(big.resize(img.size, Image.LANCZOS), (0, 0), big.resize(img.size, Image.LANCZOS))


side = Image.new("RGB", (164, 314), BG)
envelope(side, 82, 118, 78)
d = ImageDraw.Draw(side)
d.text((82, 196), "RenanMail", font=font(19), fill=INK, anchor="mm")
d.rectangle([0, 311, 164, 314], fill=DOT)
side.save(OUT / "sidebar.bmp")

head = Image.new("RGB", (150, 57), BG)
envelope(head, 30, 30, 32)
ImageDraw.Draw(head).text((56, 29), "RenanMail", font=font(15), fill=INK, anchor="lm")
head.save(OUT / "header.bmp")
