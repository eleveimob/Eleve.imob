/** Salvar arquivos escolhendo o destino: janela nativa "Salvar como" quando o navegador permite, download comum como alternativa. */

type PickerWindow = Window & {
  showSaveFilePicker?: (options?: { suggestedName?: string; types?: Array<{ description?: string; accept: Record<string, string[]> }> }) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }>;
};

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Pede ao usuário onde salvar (File System Access API). Devolve "saved", "cancelled" ou "downloaded" (alternativa
 * quando o navegador não oferece a janela, como Safari e Firefox).
 */
export async function saveBlobAs(blob: Blob, fileName: string, description = "Arquivo"): Promise<"saved" | "cancelled" | "downloaded"> {
  const picker = (window as PickerWindow).showSaveFilePicker;
  if (typeof picker === "function") {
    try {
      const extension = fileName.includes(".") ? `.${fileName.split(".").pop()!.toLowerCase()}` : "";
      const handle = await picker.call(window, { suggestedName: fileName, types: extension ? [{ description, accept: { [blob.type || "application/octet-stream"]: [extension] } }] : undefined });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return "saved";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // Qualquer outra falha (iframe, permissão): cai no download comum.
    }
  }
  downloadBlob(blob, fileName);
  return "downloaded";
}

/**
 * Pede o destino ANTES de processar (a janela "Salvar como" só abre logo após um clique) e devolve um objeto para gravar
 * o arquivo quando ele ficar pronto. Sem suporte do navegador, o download comum é feito no momento da gravação.
 * Devolve null quando o usuário cancela a janela.
 */
export async function prepareSave(fileName: string, description = "Arquivo"): Promise<null | { write: (blob: Blob) => Promise<"saved" | "downloaded"> }> {
  const picker = (window as PickerWindow).showSaveFilePicker;
  if (typeof picker === "function") {
    try {
      const extension = fileName.includes(".") ? `.${fileName.split(".").pop()!.toLowerCase()}` : "";
      const mime = extension === ".zip" ? "application/zip" : "application/octet-stream";
      const handle = await picker.call(window, { suggestedName: fileName, types: extension ? [{ description, accept: { [mime]: [extension] } }] : undefined });
      return {
        write: async (blob) => {
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          return "saved";
        },
      };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return null;
    }
  }
  return { write: async (blob) => { downloadBlob(blob, fileName); return "downloaded"; } };
}
