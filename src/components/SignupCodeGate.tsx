import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

type Review = "pending" | "approved" | "rejected";

/** Quem acabou de se cadastrar: aguarda só a aprovação do gestor. A tela confere sozinha e abre o sistema assim que ele aprovar. */
export function SignupCodeGate({ onSignOut }: { onSignOut: () => void }) {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ["my-review-poll"],
    refetchInterval: 5_000,
    refetchIntervalInBackground: true,
    staleTime: 0,
    queryFn: async (): Promise<Review> => {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id;
      if (!userId) return "pending";
      const { data } = await (supabase as any).from("profiles").select("approved, access_status").eq("id", userId).maybeSingle();
      if (data?.access_status === "rejected") return "rejected";
      return data?.approved === true && data?.access_status === "approved" ? "approved" : "pending";
    },
  });

  useEffect(() => {
    if (status.data === "approved") void queryClient.invalidateQueries({ queryKey: ["current-access"] });
  }, [status.data, queryClient]);

  const rejected = status.data === "rejected";
  const approved = status.data === "approved";

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#e9ecf0] px-4">
      <div role="status" aria-live="polite" className="w-full max-w-md rounded-[20px] border border-[#e9e9e7] bg-card p-8 text-center shadow-[0_24px_60px_-40px_rgba(0,0,0,.45)]">
        {rejected ? (
          <>
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-rose-500/10 text-rose-600"><ShieldX className="size-6" /></span>
            <h1 className="mt-4 text-lg font-semibold text-[#0b1a33]">Acesso não autorizado</h1>
            <p className="mt-3 text-sm text-[#666]">O gestor não liberou este cadastro. Fale com ele se acha que houve engano.</p>
          </>
        ) : approved ? (
          <>
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600"><CheckCircle2 className="size-6" /></span>
            <h1 className="mt-4 text-lg font-semibold text-[#0b1a33]">Acesso liberado</h1>
            <p className="mt-3 flex items-center justify-center gap-2 text-sm text-[#666]"><Loader2 className="size-4 animate-spin" /> Entrando no sistema…</p>
          </>
        ) : (
          <>
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-orange-500/10 text-orange-700"><Loader2 className="size-6 animate-spin" /></span>
            <h1 className="mt-4 text-lg font-semibold text-[#0b1a33]">Aguardando o gestor</h1>
            <p className="mt-3 text-sm text-[#666]">Seu cadastro foi recebido. Assim que o gestor liberar, o sistema abre sozinho: não precisa digitar nada nem atualizar a página.</p>
          </>
        )}
        <Button type="button" className="mt-5" variant="outline" onClick={onSignOut}>Sair da conta</Button>
      </div>
    </div>
  );
}
