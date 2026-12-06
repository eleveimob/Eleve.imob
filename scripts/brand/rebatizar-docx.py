"""Aplica a marca ELEVE nos modelos Word de public/documentos: troca textos da marca antiga,
dados cadastrais e o logotipo do cabeçalho. Uso: python scripts/brand/rebatizar-docx.py"""
import os, re, sys, zipfile, shutil, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DOCS = os.path.join(ROOT, "public", "documentos")
BANNER = os.path.join(ROOT, "scripts", "brand", "docx-cabecalho.png")
LOGO = os.path.join(ROOT, "scripts", "brand", "docx-logo.png")

PAIRS = [
    ("VETORIAL IMÓVEIS E ARQUITETURA LTDA", "ELEVE GESTÃO IMOBILIÁRIA"),
    ("VETORIAL IMÓVEIS E ARQUITETURA", "ELEVE GESTÃO IMOBILIÁRIA"),
    ("Vetorial Imóveis e Arquitetura", "ELEVE Gestão Imobiliária"),
    ("Vetorial Imóveis", "ELEVE Gestão Imobiliária"),
    ("27.133.510/0001-93", "00.000.000/0000-00"),
    ("30038-J", "00000-J"),
    ("Av. Ver. Aristides Anízio dos Santos, 40 – Indaiá, Caraguatatuba-SP", "Endereço da imobiliária"),
    ("Av. Ver. Aristides Anízio dos Santos, 40", "Endereço da imobiliária"),
    ("www.vetorialimoveisearquitetura.com.br", "www.eleveimob.com.br"),
    ("www.vetorialimoveisearquitetura.com", "www.eleveimob.com.br"),
    ("vetorialimoveisearquitetura.com", "eleveimob.com.br"),
    ("Arthur Barcellos Cavalcante Silva", "Responsável 1 da ELEVE"),
    ("Mario de Moraes Costa", "Responsável 2 da ELEVE"),
    ("48.576.786-7", ""),
    ("43.372.087-6", ""),
    ("arthur@eleveimob.com.br", ""),
    ("mario@eleveimob.com.br", ""),
]


def fix(xml: str) -> str:
    for a, b in PAIRS:
        xml = xml.replace(a, b)
    # e-mails pessoais já trocados de domínio na passada acima
    for a, b in PAIRS[-2:]:
        xml = xml.replace(a, b)
    xml = re.sub(r"VETORIAL", "ELEVE", xml)
    xml = re.sub(r"Vetorial", "ELEVE", xml)
    xml = re.sub(r"vetorial", "eleve", xml)
    return xml


for name in sorted(os.listdir(DOCS)):
    if not name.endswith(".docx"):
        continue
    path = os.path.join(DOCS, name)
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".docx").name
    with zipfile.ZipFile(path) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename.endswith(".xml") or item.filename.endswith(".rels"):
                data = fix(data.decode("utf-8")).encode("utf-8")
            elif item.filename == "word/media/image1.png":
                # cabeçalho largo (faixa escura) ou logotipo solto sobre fundo claro
                from PIL import Image
                import io
                w, h = Image.open(io.BytesIO(data)).size
                data = open(BANNER if w / h > 4 else LOGO, "rb").read()
            zout.writestr(item, data)
    shutil.move(tmp, path)
    print("ok", name)
