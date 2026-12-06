// Card "Ficha de elaboração de contrato" em Documentos: lista as fichas do corretor, cria, reabre, duplica e apaga.
import { useState } from "react";
import { ClipboardSignature, Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createEmptySheet,
  deleteSheet,
  loadSheet,
  saveSheet,
  SHEETS_KEY,
  useSheets,
} from "@/lib/contractSheet/store";
import { sheetFileName } from "@/lib/contractSheet/config";
import { ContractSheetWizard } from "./ContractSheetWizard";

export function ContractSheetCard() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const sheets = useSheets(open);

  async function create() {
    setBusy(true);
    try {
      setCurrent(await createEmptySheet());
      void queryClient.invalidateQueries({ queryKey: SHEETS_KEY });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar a ficha.");
    } finally {
      setBusy(false);
    }
  }

  async function duplicate(id: string) {
    setBusy(true);
    try {
      const source = await loadSheet(id);
      if (!source) throw new Error("Ficha não encontrada.");
      const newId = await createEmptySheet();
      const idMap = (list: typeof source.sheet.sellers) =>
        list.map((party) => ({ ...party, id: crypto.randomUUID() }));
      await saveSheet({
        sheet: {
          ...source.sheet,
          id: newId,
          status: "rascunho",
          controlNumber: "",
          sellers: idMap(source.sheet.sellers),
          buyers: idMap(source.sheet.buyers),
        },
      });
      void queryClient.invalidateQueries({ queryKey: SHEETS_KEY });
      toast.success("Ficha duplicada como rascunho (sem os documentos enviados).");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível duplicar.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (
      !window.confirm(
        "Apagar esta ficha e todos os documentos enviados nela? Isso não pode ser desfeito.",
      )
    )
      return;
    try {
      await deleteSheet(id);
      queryClient.removeQueries({ queryKey: ["contract-sheet", id] });
      void queryClient.invalidateQueries({ queryKey: SHEETS_KEY });
      toast.success("Ficha apagada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível apagar.");
    }
  }

  return (
    <>
      <article
        className="flex flex-col justify-between gap-4 rounded-[1.45rem] border-2 border-accent bg-[#0b1a33] p-5 text-white shadow-sm"
        data-testid="contract-sheet-card"
      >
        <div>
          <ClipboardSignature className="size-7 text-accent" />
          <h3 className="mt-3 text-lg font-black uppercase">Ficha de elaboração de contrato</h3>
          <p className="mt-1 text-sm text-white/75">
            Vendedores, compradores, imóvel e pagamento em um passo a passo, com leitura dos
            documentos pela IA. Gera PDF e Word.
          </p>
        </div>
        <Button
          type="button"
          className="bg-accent text-white hover:bg-accent/90"
          onClick={() => setOpen(true)}
          data-testid="contract-sheet-open"
        >
          Abrir fichas
        </Button>
      </article>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setCurrent(null);
        }}
      >
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:h-[92vh] sm:max-w-5xl sm:rounded-2xl">
          <DialogHeader className="border-b p-4 text-left">
            <DialogTitle>Ficha de elaboração de contrato</DialogTitle>
            <DialogDescription>
              Só você vê as suas fichas. Os documentos ficam em armazenamento privado.
            </DialogDescription>
          </DialogHeader>
          {current ? (
            <ContractSheetWizard
              sheetId={current}
              onClose={() => {
                setCurrent(null);
                void queryClient.invalidateQueries({ queryKey: SHEETS_KEY });
              }}
            />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <Button
                type="button"
                onClick={() => void create()}
                disabled={busy}
                data-testid="contract-sheet-new"
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}{" "}
                Nova ficha
              </Button>
              {sheets.isPending ? (
                <p className="mt-4 text-sm text-muted-foreground">Carregando…</p>
              ) : null}
              {sheets.isError ? (
                <p className="mt-4 text-sm text-destructive">
                  Não foi possível carregar as fichas.
                </p>
              ) : null}
              {sheets.data && !sheets.data.length ? (
                <p className="mt-6 text-center text-sm text-muted-foreground">
                  Nenhuma ficha ainda.
                </p>
              ) : null}
              <ul className="mt-4 grid gap-2" data-testid="contract-sheet-list">
                {(sheets.data ?? []).map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl border p-3"
                  >
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => setCurrent(item.id)}
                    >
                      <span className="block truncate font-bold">
                        {sheetFileName({
                          sheetDate: item.sheetDate ?? "",
                          deal: { propertyCode: item.propertyCode } as never,
                        })}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {item.status === "finalizada" ? "Finalizada" : "Rascunho"} · atualizada em{" "}
                        {new Date(item.updatedAt).toLocaleDateString("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                        })}
                      </span>
                    </button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Duplicar ficha"
                      disabled={busy}
                      onClick={() => void duplicate(item.id)}
                    >
                      <Copy className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Apagar ficha"
                      onClick={() => void remove(item.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
