import { Loader2, Send, UserRound } from "lucide-react";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAssignLeads, useLeadTargets, type LeadTarget } from "@/lib/leads";
import { cn } from "@/lib/utils";

/** Seletor de responsável para o Gestor e a Secretária: quem está na roleta hoje vem primeiro (na ordem do sorteio), os demais depois. */
export function OwnerSelect({ id, value, onChange, className, emptyLabel = "Sem dono (fila da equipe)" }: { id?: string; value: string; onChange: (value: string) => void; className?: string; emptyLabel?: string }) {
  const targets = useLeadTargets(true);
  const roleta = (targets.data ?? []).filter((target) => target.in_roleta);
  const others = (targets.data ?? []).filter((target) => !target.in_roleta);
  return (
    <select id={id} className={className} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{emptyLabel}</option>
      {roleta.length ? <optgroup label="Na roleta hoje (ordem do sorteio)">{roleta.map((target, index) => <option key={target.broker_id} value={target.broker_id}>{index === 0 ? "▶ " : ""}{target.name} · {target.open_leads} em aberto</option>)}</optgroup> : null}
      {others.length ? <optgroup label="Fora da roleta">{others.map((target) => <option key={target.broker_id} value={target.broker_id}>{target.name} · {target.open_leads} em aberto</option>)}</optgroup> : null}
    </select>
  );
}

function Row({ target, next, busy, onPick }: { target: LeadTarget; next?: boolean; busy: boolean; onPick: () => void }) {
  return (
    <button type="button" disabled={busy} onClick={onPick} className={cn("flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:border-orange-400 hover:bg-orange-50/50 disabled:opacity-60", next && "border-orange-300 bg-orange-50/70")}>
      <BrokerAvatar name={target.name} photoUrl={target.photo_url} className="size-9 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold">{target.name}{next ? <span className="ml-2 rounded-full bg-orange-500 px-2 py-0.5 text-[9px] font-black uppercase text-foreground">Próximo da roleta</span> : null}</span>
        <span className="block text-[11px] text-zinc-500">{target.in_roleta && target.draw_order ? `${target.draw_order}º na roleta · ` : ""}{target.open_leads} em aberto · {target.leads_today} hoje</span>
      </span>
      <Send className="size-4 shrink-0 text-zinc-400" />
    </button>
  );
}

/** Direciona os leads selecionados: roleta primeiro; fora da roleta como opção secundária. */
export function DirectLeadsDialog({ open, ids, onClose, onDone }: { open: boolean; ids: string[]; onClose: () => void; onDone: () => void }) {
  const targets = useLeadTargets(open);
  const assign = useAssignLeads();
  const roleta = (targets.data ?? []).filter((target) => target.in_roleta);
  const others = (targets.data ?? []).filter((target) => !target.in_roleta);

  function pick(target: LeadTarget | null) {
    assign.mutate({ ids, brokerId: target?.broker_id ?? null }, {
      onSuccess: (count) => { toast.success(target ? `${count} lead${count === 1 ? "" : "s"} direcionado${count === 1 ? "" : "s"} para ${target.name}.` : "Responsável removido."); onDone(); },
      onError: (error) => toast.error((error as { message?: string } | null)?.message || "Não foi possível direcionar os leads."),
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[88vh] w-[min(520px,96vw)] max-w-none gap-0 overflow-y-auto rounded-3xl p-0">
        <div className="border-b px-6 py-5">
          <DialogTitle className="text-lg font-black tracking-tight">Direcionar {ids.length} lead{ids.length === 1 ? "" : "s"}</DialogTitle>
          <DialogDescription className="mt-1 text-xs">O lead aparece na central do corretor escolhido e some das demais. Escolha primeiro entre quem está na roleta hoje.</DialogDescription>
        </div>
        <div className="space-y-4 p-5">
          {targets.isLoading ? <div className="grid min-h-24 place-items-center"><Loader2 className="size-5 animate-spin text-orange-500" /></div> : (
            <>
              <section>
                <h3 className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-orange-700">Na roleta hoje (ordem do sorteio)</h3>
                <div className="space-y-1.5">
                  {roleta.length ? roleta.map((target, index) => <Row key={target.broker_id} target={target} next={index === 0} busy={assign.isPending} onPick={() => pick(target)} />) : <p className="rounded-xl border border-dashed p-3 text-xs text-zinc-500">Ninguém presente na roleta agora. Use a lista abaixo.</p>}
                </div>
              </section>
              {others.length ? (
                <section>
                  <h3 className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-zinc-500">Fora da roleta (opção secundária)</h3>
                  <div className="space-y-1.5">{others.map((target) => <Row key={target.broker_id} target={target} busy={assign.isPending} onPick={() => pick(target)} />)}</div>
                </section>
              ) : null}
              <button type="button" disabled={assign.isPending} onClick={() => pick(null)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-800"><UserRound className="size-3.5" /> Deixar sem responsável (fila da Gestão)</button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
