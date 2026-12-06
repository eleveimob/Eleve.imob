import { useMemo, useState } from "react";
import { FileDown, MapPin, Plus, Route as RouteIcon, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { jsPDF } from "jspdf";
import { drawBrandBanner, spacedText } from "@/lib/pdfBrand";

export type VisitProperty = {
  id: string;
  neighborhood: string;
  appointmentTime: string;
  propertyLink: string;
  googleLocation: string;
};

function makeProperty(): VisitProperty {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    neighborhood: "",
    appointmentTime: "",
    propertyLink: "",
    googleLocation: "",
  };
}

function safeName(value: string) {
  return value.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ") || "Roteiro de Visitas";
}

function writeLink(doc: jsPDF, text: string, x: number, y: number, maxWidth: number, url: string) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(31, 58, 104);
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  lines.forEach((line, index) => {
    doc.textWithLink(line, x, y + index * 4.5, { url });
  });
  doc.setTextColor(20, 30, 40);
  return y + Math.max(1, lines.length) * 4.5;
}

function drawHeader(doc: jsPDF, first = false) {
  drawBrandBanner(doc, 26, first ? {} : { compact: true, rightTitle: "Roteiro de visitas" });
  if (first) {
    const width = doc.internal.pageSize.getWidth();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.6);
    doc.setTextColor(31, 58, 104);
    spacedText(doc, "ROTEIRO DE VISITAS", width / 2, 38, 1.4, "center");
    doc.setFont("times", "bold");
    doc.setFontSize(18);
    doc.setTextColor(25, 25, 25);
    doc.text("Seu roteiro de visitas", width / 2, 46, { align: "center" });
    doc.setDrawColor(31, 58, 104);
    doc.setLineWidth(0.36);
    doc.line(width / 2 - 18, 50, width / 2 + 18, 50);
  }
}

function exportVisitRoutePdf(properties: VisitProperty[]) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const left = 18;
  const right = width - 18;
  const contentWidth = right - left;

  const groups = new Map<string, VisitProperty[]>();
  properties.forEach((item) => {
    const neighborhood = item.neighborhood.trim() || "Bairro não informado";
    groups.set(neighborhood, [...(groups.get(neighborhood) ?? []), item]);
  });

  // Cabeçalho preto com o logo ampliado e detalhes laranja. Todo o restante é texto sobre fundo branco.
  drawHeader(doc, true);

  let y = 60;
  const maxY = height - 14;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(35, 42, 52);

  for (const [neighborhood, items] of groups) {
    const estimatedGroupHeight = 8 + items.reduce((sum, item) => {
      const linkLines = item.propertyLink.trim() ? Math.max(1, Math.ceil(item.propertyLink.trim().length / 88)) : 0;
      const locationLines = item.googleLocation.trim() ? Math.max(1, Math.ceil(item.googleLocation.trim().length / 88)) : 0;
      return sum + 9 + (linkLines * 4.5) + (locationLines * 4.5) + 5;
    }, 0);

    if (y + estimatedGroupHeight > maxY && y > 36) {
      doc.addPage();
      drawHeader(doc);
      y = 36;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(20, 30, 40);
    doc.text(`*${neighborhood}*`, left, y);
    y += 7;

    items.forEach((item) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(20, 30, 40);
      doc.text(`${item.appointmentTime.trim() ? `${item.appointmentTime.trim()} - ` : ""}`, left + 2, y);
      y += 4;

      if (item.propertyLink.trim()) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
        doc.setTextColor(20, 30, 40);
        doc.text("Imóvel:", left + 2, y);
        const labelWidth = 16;
        y = writeLink(doc, item.propertyLink.trim(), left + 2 + labelWidth, y, contentWidth - labelWidth - 2, item.propertyLink.trim());
      }

      if (item.googleLocation.trim()) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
        doc.setTextColor(20, 30, 40);
        doc.text("Rota:", left + 2, y);
        const labelWidth = 13;
        y = writeLink(doc, item.googleLocation.trim(), left + 2 + labelWidth, y, contentWidth - labelWidth - 2, item.googleLocation.trim());
      }

      y += 5;
    });

    y += 3;
  }

  const file = `${safeName(groups.size ? [...groups.keys()][0] : "Roteiro de Visitas")}-roteiro-visitas.pdf`;
  doc.save(file);
}

export function RoteiroVisitasDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [properties, setProperties] = useState<VisitProperty[]>([makeProperty()]);

  const grouped = useMemo(() => {
    const map = new Map<string, VisitProperty[]>();
    properties.forEach((item) => {
      const key = item.neighborhood.trim() || "Bairro ainda não informado";
      map.set(key, [...(map.get(key) ?? []), item]);
    });
    return map;
  }, [properties]);

  function update(index: number, key: keyof Omit<VisitProperty, "id">, value: string) {
    setProperties((current) => current.map((item, i) => i === index ? { ...item, [key]: value } : item));
  }

  function addProperty() {
    setProperties((current) => [...current, makeProperty()]);
  }

  function removeProperty(index: number) {
    if (properties.length === 1) return;
    setProperties((current) => current.filter((_, i) => i !== index));
  }

  function generatePdf() {
    const valid = properties.filter((item) => item.neighborhood.trim() || item.appointmentTime.trim() || item.propertyLink.trim() || item.googleLocation.trim());
    if (!valid.length) {
      toast.error("Preencha pelo menos um imóvel antes de gerar o PDF.");
      return;
    }
    exportVisitRoutePdf(valid);
    toast.success("Roteiro de visitas exportado em PDF.");
  }

  return (
    <>
      <div className="bg-gradient-to-r from-black via-zinc-900 to-orange-500 px-6 py-6 text-white sm:px-8">
        <DialogHeader className="text-left">
          <div className="mb-3 inline-flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-orange-100">
            <RouteIcon className="size-3.5" /> Central documental ELEVE
          </div>
          <DialogTitle className="text-2xl font-black tracking-[-0.035em] text-white">Roteiro de Visitas</DialogTitle>
          <DialogDescription className="text-white/60">Organize os imóveis por bairro, defina a sequência e gere um PDF simples, pronto para compartilhar no WhatsApp.</DialogDescription>
        </DialogHeader>
      </div>

      <ScrollArea className="max-h-[68vh]">
        <div className="space-y-5 p-6 sm:p-8">
          {properties.map((property, index) => {
            const neighborhoodKey = property.neighborhood.trim() || "Bairro ainda não informado";
            const isFirstOfNeighborhood = grouped.get(neighborhoodKey)?.[0]?.id === property.id;
            return (
              <div key={property.id} className="space-y-3">
                {isFirstOfNeighborhood ? (
                  <div className="flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5">
                    <MapPin className="size-4 text-orange-500" />
                    <span className="text-[10px] font-black uppercase tracking-[0.15em] text-orange-700">{neighborhoodKey}</span>
                  </div>
                ) : null}
                <section className="rounded-[1.35rem] border border-[#dce5ed] bg-gradient-to-br from-[#f8fbfd] via-white to-[#f5f9fc] p-5 shadow-[0_16px_35px_-30px_rgba(4,29,61,.35)]">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-xs font-black text-white">{index + 1}</span>
                      <div className="min-w-0">
                        <p className="text-[9px] font-black uppercase tracking-[0.15em] text-orange-700 dark:text-orange-500">Roteiro</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-black text-foreground">{index + 1}° imóvel</h3>
                          <div className="flex items-center gap-1.5">
                            <Label htmlFor={`visit-time-${property.id}`} className="text-[10px] font-bold text-[#52667d]">Horário</Label>
                            <Input
                              id={`visit-time-${property.id}`}
                              type="time"
                              value={property.appointmentTime}
                              onChange={(event) => update(index, "appointmentTime", event.target.value)}
                              className="h-9 w-[120px] rounded-lg bg-card px-2.5 text-sm font-semibold text-foreground"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                    {properties.length > 1 ? (
                      <Button type="button" variant="ghost" size="icon" onClick={() => removeProperty(index)} className="shrink-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700">
                        <Trash2 className="size-4" />
                      </Button>
                    ) : null}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <div className="mb-1.5 flex items-center gap-1.5"><Label className="text-[11px] font-bold text-[#24384f]">Bairro</Label><span className="text-[9px] font-black uppercase text-rose-500">Obrigatório</span></div>
                      <Input value={property.neighborhood} onChange={(event) => update(index, "neighborhood", event.target.value)} placeholder="Ex.: Martim de Sá" className="h-11 rounded-xl bg-card" />
                    </div>
                    <div>
                      <div className="mb-1.5"><Label className="text-[11px] font-bold text-[#24384f]">Link do Imóvel</Label></div>
                      <Input value={property.propertyLink} onChange={(event) => update(index, "propertyLink", event.target.value)} placeholder="https://..." className="h-11 rounded-xl bg-card" />
                    </div>
                    <div>
                      <div className="mb-1.5"><Label className="text-[11px] font-bold text-[#24384f]">Localização do Google</Label></div>
                      <Input value={property.googleLocation} onChange={(event) => update(index, "googleLocation", event.target.value)} placeholder="Link do Google Maps" className="h-11 rounded-xl bg-card" />
                    </div>
                  </div>
                </section>
              </div>
            );
          })}

          <Button type="button" variant="outline" onClick={addProperty} className="h-11 w-full rounded-xl border-zinc-900/20 text-zinc-900 hover:bg-zinc-900/5">
            <Plus className="size-4" /> Adicionar
          </Button>
        </div>
      </ScrollArea>

      <DialogFooter className="sticky bottom-0 border-t border-black/10 bg-white/95 px-6 py-4 backdrop-blur sm:px-8">
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button onClick={generatePdf} className="bg-zinc-900 hover:bg-zinc-900"><FileDown className="size-4" /> Gerar PDF</Button>
      </DialogFooter>
    </>
  );
}
