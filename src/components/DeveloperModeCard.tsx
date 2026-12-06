import { useState } from "react";
import { Code2, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { announceDeveloperModeChange, resetAccessCaches } from "@/lib/developerModeSync";
import { useCurrentAccess } from "@/lib/management";

/** Modo desenvolvedor (só contas de desenvolvedor veem): liga o acesso integral a todo o sistema e a 100% dos dados. */
export function DeveloperModeCard() {
  const access = useCurrentAccess();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const developer = access.data?.developer;
  if (!developer?.enabled) return null;

  async function toggle(next: boolean) {
    setBusy(true);
    try {
      const { error } = await (supabase as any).rpc("set_developer_mode", { _on: next });
      if (error) throw error;
      // O papel da conta muda no servidor: refaz tudo o que estava em cache (menus, listas, permissões).
      await resetAccessCaches(queryClient);
      announceDeveloperModeChange();
      toast.success(next ? "Modo desenvolvedor ligado: acesso integral ao sistema." : "Modo desenvolvedor desligado.");
    } catch (error) {
      toast.error((error as { message?: string } | null)?.message || "Não foi possível mudar o modo desenvolvedor.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-orange-300/60 bg-gradient-to-r from-orange-50 to-white p-5 sm:flex-row sm:items-center sm:justify-between" aria-label="Modo desenvolvedor">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-black text-orange-300"><Code2 className="size-5" /></span>
        <div>
          <p className="text-sm font-black text-foreground">Modo desenvolvedor {developer.mode ? <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black uppercase text-emerald-700">ligado</span> : <span className="ml-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-black uppercase text-zinc-500">desligado</span>}</p>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
            Com o modo ligado, esta conta tem acesso integral a tudo no sistema e a 100% dos dados, inclusive o que o gestor não vê (leads, conversas de WhatsApp, financeiro pessoal, agenda e memórias, em leitura).
            Com o modo desligado, esta conta vira uma conta de corretor comum: só os próprios dados e as páginas de um corretor. Ligar e desligar fica registrado na auditoria.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        {busy ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
        <Switch checked={developer.mode} disabled={busy} onCheckedChange={(checked) => void toggle(checked)} aria-label="Modo desenvolvedor" />
      </div>
    </section>
  );
}
