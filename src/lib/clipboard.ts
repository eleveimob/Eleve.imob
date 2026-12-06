import { toast } from "sonner";

/** Copia o texto para a área de transferência e avisa o resultado. */
export async function copyText(text: string, message = "Copiado") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(message);
  } catch {
    toast.error("Não foi possível copiar. Selecione e copie manualmente.");
  }
}
