/**
 * Ponto único de entrada do jsPDF no app. O vite.config redireciona todo `import "jspdf"`
 * para este arquivo, então os ajustes abaixo valem para qualquer PDF gerado — e o jsPDF
 * (≈400 KB) só é baixado quando alguém gera um PDF, não ao abrir o sistema.
 */
import { jsPDF } from "jspdf";

export * from "jspdf";
export default jsPDF;

type AnyText = (...args: any[]) => any;

/** align: "justify" de verdade (o jsPDF só justifica com maxWidth em algumas versões). */
function justifiedText(originalText: AnyText) {
  return function patchedText(this: any, text: any, x: number, y: number, options?: any, ...rest: any[]) {
    // Ajuste visual das propostas institucionais: o título ficava colado na borda do card anterior.
    if (text === "CIÊNCIA E AUTORIZAÇÃO" && typeof y === "number") y += 1.8;

    const align = options?.align;
    const maxWidth = Number(options?.maxWidth ?? 0);
    if (align === "justify" && typeof text === "string" && Number.isFinite(maxWidth) && maxWidth > 0) {
      const words = text.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
      if (words.length > 1) {
        const widths = words.map((word: string) => this.getTextWidth(word));
        const gap = (maxWidth - widths.reduce((sum: number, width: number) => sum + width, 0)) / (words.length - 1);
        if (Number.isFinite(gap) && gap >= 0) {
          let cursor = x;
          const childOptions = { ...options, align: "left" };
          delete childOptions.maxWidth;
          words.forEach((word: string, index: number) => {
            originalText.call(this, word, cursor, y, childOptions, ...rest);
            cursor += widths[index] + (index < words.length - 1 ? gap : 0);
          });
          return this;
        }
      }
    }
    return originalText.call(this, text, x, y, options, ...rest);
  };
}

const api = jsPDF.API as typeof jsPDF.API & { __eleveTextPatched?: boolean; events: any[] };
if (!api.__eleveTextPatched) {
  // O jsPDF v4 cria `text` em cada instância durante o construtor; o único gancho seguro
  // é o evento "initialized" de cada documento.
  api.events.push([
    "initialized",
    function installInstanceText(this: any) {
      if (this.__eleveInstanceTextPatched || typeof this.text !== "function") return;
      this.text = justifiedText(this.text.bind(this) as AnyText).bind(this);
      this.__eleveInstanceTextPatched = true;
      // Relatórios com o rodapé ELEVE recebem o rodapé completo (com "Página X de Y") quando o PDF é gerado
      // (save() e output() passam por aqui), quando o total de páginas já é conhecido.
      if (typeof this.output === "function") {
        const doc = this;
        const originalOutput = this.output.bind(this);
        this.output = (...args: unknown[]) => {
          if (typeof doc.__eleveFinalizePage === "function" && !doc.__elevePagesFinalized) {
            doc.__elevePagesFinalized = true;
            const total = doc.getNumberOfPages();
            const current = doc.getCurrentPageInfo?.().pageNumber ?? total;
            for (let page = 1; page <= total; page += 1) {
              doc.setPage(page);
              doc.__eleveFinalizePage(page, total);
            }
            doc.setPage(current);
          }
          return originalOutput(...args);
        };
      }
    },
  ]);
  api.__eleveTextPatched = true;
}
