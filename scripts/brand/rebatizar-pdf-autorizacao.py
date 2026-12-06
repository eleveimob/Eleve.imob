"""Aplica a marca ELEVE no modelo em PDF da autorização de comercialização
(public/documentos/autorizacao-comercializacao-modelo.pdf): novo cabeçalho e textos da imobiliária.
As posições dos campos não mudam (src/lib/authorizationTemplateFields.ts continua valendo).
Uso: python scripts/brand/rebatizar-pdf-autorizacao.py <pdf_original> (grava no lugar do modelo)."""
import io, os, sys
import pymupdf
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = sys.argv[1]
OUT = os.path.join(ROOT, "public", "documentos", "autorizacao-comercializacao-modelo.pdf")
INK = (5, 11, 22)

# Cabeçalho: faixa preto-azulada com o logotipo claro à esquerda e um filete prata embaixo.
W, H = 2382, 288
banner = Image.new("RGB", (W, H), INK)
logo = Image.open(os.path.join(ROOT, "public", "eleve-logo.png")).convert("RGBA")
lh = 210
logo = logo.resize((round(logo.width * lh / logo.height), lh), Image.LANCZOS)
banner.paste(logo, (40, (H - 14 - lh) // 2), logo)
for x in range(W):
    t = abs(x / W - 0.5) * 2
    c = tuple(round(a + (b - a) * t) for a, b in zip((230, 234, 239), (91, 107, 128)))
    for y in range(H - 14, H):
        banner.putpixel((x, y), c)
buf = io.BytesIO(); banner.save(buf, "PNG"); png = buf.getvalue()

LINES = {
    0: [((62, 200, 500, 216), "a \"ELEVE GESTÃO IMOBILIÁRIA\", inscrita no CRECI sob nº 00000-J, com sede na"),
        ((62, 216, 510, 232), "[endereço da imobiliária], a intermediar a VENDA ou LOCAÇÃO do imóvel"),
        ((60, 468, 338, 484), "A ELEVE Gestão Imobiliária tem exclusividade na venda")],
    1: [((63, 238, 370, 254), "elaborada pela \"ELEVE GESTÃO IMOBILIÁRIA\", CRECI 00000-J.")],
}

doc = pymupdf.open(SRC)
for i, page in enumerate(doc):
    header = pymupdf.Rect(0, 0, page.rect.width, 72)
    page.add_redact_annot(header, fill=[c / 255 for c in INK])
    for rect, _ in LINES.get(i, []):
        page.add_redact_annot(pymupdf.Rect(rect), fill=[1, 1, 1])
    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_REMOVE, graphics=pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_TOUCHED)
    page.insert_image(header, stream=png, keep_proportion=False)
    for rect, text in LINES.get(i, []):
        r = pymupdf.Rect(rect)
        page.insert_text((r.x0, r.y1 - 4.2), text, fontname="helv", fontsize=9.2, color=(0.13, 0.13, 0.13))
doc.save(OUT, garbage=4, deflate=True)
print("ok", OUT)

# Ícones e detalhes laranja do modelo -> azul-marinho / azul-aço (cores dentro dos desenhos vetoriais).
import re
SWAP = [((0.976, 0.549, 0.082), (0.122, 0.227, 0.408)), ((1.0, 0.569, 0.302), (0.576, 0.663, 0.784))]
NUM = rb"(-?\d*\.?\d+)"
PAT = re.compile(NUM + rb"\s+" + NUM + rb"\s+" + NUM + rb"(\s+(?:rg|RG|sc|SC|scn|SCN)\b)")

def swap(m):
    rgb = tuple(float(x) for x in m.groups()[:3])
    for old, new in SWAP:
        if all(abs(a - b) < 0.02 for a, b in zip(rgb, old)):
            return (" ".join(f"{v:.3f}" for v in new)).encode() + m.group(4)
    return m.group(0)

doc = pymupdf.open(OUT)
changed = 0
for xref in range(1, doc.xref_length()):
    if not doc.xref_is_stream(xref):
        continue
    try:
        data = doc.xref_stream(xref)
    except Exception:
        continue
    if not data or (b" rg" not in data and b" sc" not in data and b" RG" not in data):
        continue
    new = PAT.sub(swap, data)
    if new != data:
        doc.update_stream(xref, new)
        changed += 1
doc.save(OUT, incremental=True, encryption=pymupdf.PDF_ENCRYPT_KEEP)
print("cores trocadas em", changed, "desenhos")
