import { useRouterState } from "@tanstack/react-router";
import { Copy, Radio, Tablet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCurrentAccess } from "@/lib/management";

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("copy_failed");
}

export function RoletaLiveButton() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const access = useCurrentAccess();

  // Links de transmissão Live e Tablet são ferramentas exclusivas do gestor.
  if (pathname !== "/roleta" || !access.data?.isManager) return null;

  async function handleCopy(path: string, label: string) {
    const url = `${window.location.origin}${path}`;
    try {
      await copyText(url);
      toast.success(`Link permanente da ${label} copiado.`, {
        description: url,
      });
    } catch {
      toast.error("Não foi possível copiar o link automaticamente.", {
        description: url,
      });
    }
  }

  return (
    <div className="fixed bottom-6 right-5 z-[75] flex flex-col items-end gap-3 sm:bottom-7 sm:right-7">
      <Button
        type="button"
        onClick={() => void handleCopy("/roleta-tablet", "Roleta Live Tablet")}
        className="group h-12 rounded-2xl border border-emerald-200/20 bg-black px-4 text-white shadow-[0_20px_55px_-20px_rgba(0,0,0,.75)] hover:bg-[#272727] hover:text-white"
        title="Copiar link de acesso autenticado da Roleta Live Tablet"
      >
        <span className="relative flex size-7 items-center justify-center rounded-xl bg-emerald-300/10 text-emerald-200">
          <Tablet className="relative size-4" />
        </span>
        <span className="text-left leading-none">
          <span className="block text-[11px] font-black uppercase tracking-[0.12em]">Roleta Live Tablet</span>
          <span className="mt-1 flex items-center gap-1 text-[9px] font-semibold text-white/55"><Copy className="size-3" /> copiar link autenticado</span>
        </span>
      </Button>

      <Button
        type="button"
        onClick={() => void handleCopy("/roleta-live", "Roleta Live")}
        className="group h-12 rounded-2xl border border-orange-200/20 bg-black px-4 text-white shadow-[0_20px_55px_-20px_rgba(0,0,0,.75)] hover:bg-[#272727] hover:text-white"
        title="Copiar link de acesso autenticado da Roleta Live"
      >
        <span className="relative flex size-7 items-center justify-center rounded-xl bg-orange-300/10 text-orange-200">
          <span className="absolute size-2 rounded-full bg-emerald-400 animate-ping opacity-70" />
          <Radio className="relative size-4" />
        </span>
        <span className="text-left leading-none">
          <span className="block text-[11px] font-black uppercase tracking-[0.12em]">Roleta Live</span>
          <span className="mt-1 flex items-center gap-1 text-[9px] font-semibold text-white/55"><Copy className="size-3" /> copiar link autenticado</span>
        </span>
      </Button>
    </div>
  );
}
