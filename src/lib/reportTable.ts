import autoTable from "jspdf-autotable";

type AutoTableOptions = Parameters<typeof autoTable>[1];

/**
 * autoTable com o acabamento dos relatórios ELEVE: o cabeçalho e o rodapé de cada coluna seguem o
 * mesmo alinhamento do corpo (números à direita com o título também à direita).
 */
export default function reportTable(doc: Parameters<typeof autoTable>[0], options: AutoTableOptions) {
  const columnStyles = (options.columnStyles ?? {}) as Record<string | number, { halign?: "left" | "center" | "right" }>;
  const original = options.didParseCell;
  return autoTable(doc, {
    ...options,
    didParseCell: (data) => {
      if (data.section === "head" || data.section === "foot") {
        const halign = columnStyles[data.column.index]?.halign ?? columnStyles[String(data.column.index)]?.halign;
        if (halign) data.cell.styles.halign = halign;
      }
      original?.(data);
    },
  });
}
