import { Download, Eye, FileText, Pencil, Printer, X } from "lucide-react";
import { useState } from "react";
import { jsPDF } from "jspdf";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CONTRACT_LOGO_DATA_URI } from "@/assets/contractLogoData";

const NAVY: [number, number, number] = [18, 18, 18];
const TEAL: [number, number, number] = [31, 58, 104];
const NAME_STORAGE_KEY = "eleve:buyer-documents-card-name:v1";
const DEFAULT_NAME = "RELAÇÃO DE DOCUMENTOS DO COMPRADOR";

function buildPdf(title: string) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const width = doc.internal.pageSize.getWidth();

  doc.setFillColor(...NAVY);
  doc.rect(0, 0, width, 28, "F");
  doc.addImage(CONTRACT_LOGO_DATA_URI, "PNG", 18, 4.5, 62, 62 * (155 / 560));
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...NAVY);
  doc.text("CHECKLIST DE DOCUMENTAÇÃO", 18, 43);
  doc.setFontSize(11);
  doc.text(title, 18, 50);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(35, 45, 55);
  const intro = doc.splitTextToSize("Documentação necessária para casal ou pessoa solteira, indispensável para a formalização segura da sua compra.", width - 36);
  doc.text(intro, 18, 59);
  let y = 75;
  const section = (sectionTitle: string) => {
    doc.setFillColor(...TEAL);
    doc.rect(18, y - 5, 3, 8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...NAVY);
    doc.text(sectionTitle, 25, y + 1);
    y += 10;
  };
  section("DOCUMENTOS PESSOAIS");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(35, 45, 55);
  ["RG", "CPF", "Comprovante de residência atualizado", "Certidão de casamento (ou certidão de nascimento, se solteiro)", "Telefones de contato", "E-mail", "Profissão"].forEach((item) => { doc.text(`• ${item}`, 25, y); y += 6; });
  y += 5;
  section("DOCUMENTOS DE RENDA");
  ["Declaração de Imposto de Renda", "3 últimos holerites, extratos bancários dos últimos 3 meses ou pró-labore"].forEach((item) => { doc.text(`• ${item}`, 25, y); y += 6; });
  y += 8;
  section("OBSERVAÇÃO");
  doc.setFont("helvetica", "italic");
  doc.text(doc.splitTextToSize("No caso de casal, a documentação completa deve ser enviada em nome de ambas as pessoas.", width - 50), 25, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(103, 116, 130);
  doc.text("ELEVE GESTÃO IMOBILIÁRIA · CNPJ [PREENCHER CNPJ DA ELEVE]", 18, 287);
  return doc;
}

function downloadPdf(title: string) {
  const safeName = title.replace(/[\\/:*?\"<>|]+/g, "-").replace(/\s+/g, " ").trim() || DEFAULT_NAME;
  buildPdf(title).save(`${safeName}.pdf`);
}

function openPdf(title: string) {
  const url = buildPdf(title).output("bloburl");
  const popup = window.open(url, "_blank", "noopener,noreferrer");
  if (!popup) throw new Error("O navegador bloqueou a nova aba. Permita pop-ups para visualizar o documento.");
}

function printPdf(title: string) {
  const url = buildPdf(title).output("bloburl");
  const popup = window.open(url, "_blank");
  if (!popup) throw new Error("O navegador bloqueou a janela de impressão. Permita pop-ups e tente novamente.");
  window.setTimeout(() => {
    try {
      popup.focus();
      popup.print();
    } catch {
      // O PDF permanece aberto para impressão manual.
    }
  }, 1000);
}

function loadName() {
  if (typeof window === "undefined") return DEFAULT_NAME;
  try {
    const stored = window.localStorage.getItem(NAME_STORAGE_KEY)?.trim();
    return stored || DEFAULT_NAME;
  } catch {
    return DEFAULT_NAME;
  }
}

export function BuyerDocumentsLibraryCard({ isManager }: { isManager: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(loadName);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(name);

  function startRename() {
    setRenameValue(name);
    setRenaming(true);
  }

  function saveRename() {
    const nextName = renameValue.trim().toLocaleUpperCase("pt-BR");
    if (!nextName) return;
    setName(nextName);
    setRenameValue(nextName);
    setRenaming(false);
    try { window.localStorage.setItem(NAME_STORAGE_KEY, nextName); } catch { /* preferência local não disponível */ }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex min-h-[154px] flex-col rounded-[1.25rem] border border-[#dce6ef] bg-card p-4 text-left shadow-[0_14px_38px_-32px_rgba(4,29,61,.65)] transition duration-200 hover:-translate-y-0.5 hover:border-orange-700/25 hover:shadow-[0_20px_46px_-30px_rgba(4,29,61,.62)]"
      >
        <div className="flex items-start justify-between gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[linear-gradient(145deg,#fff7ed,#ffedd5)] text-orange-700 ring-1 ring-orange-700/10">
            <FileText className="size-5" />
          </span>
          <span className="rounded-lg bg-[#f3f7fa] px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-slate-600">PDF · A4</span>
        </div>
        <h3 className="mt-3 line-clamp-2 text-[13px] font-black leading-snug tracking-[-0.01em] text-foreground">{name}</h3>
        <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">Checklist de documentação necessária para formalização segura da compra.</p>
        <div className="mt-auto flex items-center justify-between border-t border-[#e7eef3] pt-3 text-[9px] font-bold uppercase tracking-[0.12em] text-slate-600">
          <span>PRONTO PARA IMPRESSÃO</span>
          <span className="text-orange-500">Opções</span>
        </div>
      </button>

      <Dialog open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (!nextOpen) setRenaming(false); }}>
        <DialogContent className="overflow-hidden rounded-[1.6rem] border-[#d9e4ec] p-0 sm:max-w-2xl">
          <div className="bg-gradient-to-r from-black via-zinc-900 to-orange-500 px-6 py-6 text-white">
            <DialogHeader>
              <DialogTitle className="flex items-start gap-3 text-lg font-black leading-tight">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-orange-200"><FileText className="size-5" /></span>
                <span>{name}</span>
              </DialogTitle>
              <DialogDescription className="text-white/60">Documento institucional ELEVE · PDF A4</DialogDescription>
            </DialogHeader>
          </div>

          <div className="space-y-5 p-6">
            {renaming && isManager ? (
              <div className="rounded-2xl border border-[#dce6ef] bg-[#f8fafc] p-4">
                <p className="text-[10px] font-black uppercase tracking-[0.14em] text-orange-700 dark:text-orange-500">Novo nome</p>
                <Input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} className="mt-2 rounded-xl bg-card uppercase" autoFocus onKeyDown={(event) => { if (event.key === "Enter") saveRename(); }} />
                <div className="mt-3 flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setRenaming(false)} className="rounded-xl">Cancelar</Button>
                  <Button onClick={saveRename} className="rounded-xl bg-black hover:bg-zinc-900">Salvar nome</Button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-sm leading-relaxed text-muted-foreground">Checklist de documentação necessária para formalização segura da compra.</p>
                <div className={`grid gap-2.5 ${isManager ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3"}`}>
                  <Button variant="outline" onClick={() => openPdf(name)} className="h-20 flex-col rounded-2xl border-[#dce6ef] text-zinc-900 hover:bg-orange-50"><Eye className="size-5" /><span>Visualizar</span></Button>
                  <Button variant="outline" onClick={() => printPdf(name)} className="h-20 flex-col rounded-2xl border-[#dce6ef] text-zinc-900 hover:bg-orange-50"><Printer className="size-5" /><span>Imprimir</span></Button>
                  <Button onClick={() => downloadPdf(name)} className="h-20 flex-col rounded-2xl bg-black hover:bg-zinc-900"><Download className="size-5" /><span>Baixar PDF</span></Button>
                  {isManager ? <Button variant="outline" onClick={startRename} className="h-20 flex-col rounded-2xl border-[#dce6ef] text-zinc-900 hover:bg-orange-50"><Pencil className="size-5" /><span>Renomear</span></Button> : null}
                </div>
              </>
            )}
          </div>

          <DialogFooter className="border-t border-[#e2e9ef] bg-[#fafcfd] px-6 py-4">
            <Button variant="ghost" onClick={() => setOpen(false)}><X className="size-4" /> Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
