import { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { confirmationText, followsRoulette, useDistributeLead, useDistributionQueue, type DistributionItem } from "@/lib/leadDistribution";
import { useLeadTargets } from "@/lib/leads";

const waiting = (minutes: number) => (minutes < 1 ? "agora" : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`);

/** Fila de leads da Nicole aguardando distribuição: aceita a sugestão da roleta com um clique ou escolhe outro corretor (com confirmação). */
export function DistributionQueue({ canDistribute }: { canDistribute: boolean }) {
  const queue = useDistributionQueue(true);
  const targets = useLeadTargets(canDistribute);
  const distribute = useDistributeLead();
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<{ item: DistributionItem; brokerId: string; brokerName: string } | null>(null);
  const items = queue.data ?? [];
  if (queue.isError) {
    return (
      <p role="alert" className="rounded-xl border border-border bg-muted/40 p-3 text-xs">
        Não foi possível carregar a fila de distribuição. <button type="button" className="font-bold underline" onClick={() => void queue.refetch()}>Tentar de novo</button>
      </p>
    );
  }
  if (!items.length) return null;
  const nameOf = (id: string) => (targets.data ?? []).find((target) => target.broker_id === id)?.name ?? "o corretor";

  const send = (item: DistributionItem, brokerId: string, confirmed: boolean) => distribute.mutate(
    { leadId: item.lead_id, brokerId, reason: reasons[item.lead_id], confirmed },
    {
      onSuccess: () => { toast.success(`Lead enviado para ${nameOf(brokerId)}. Ele recebe o histórico da conversa com a Nicole.`); setPending(null); },
      onError: (error) => { toast.error((error as { message?: string } | null)?.message || "Não foi possível distribuir o lead."); setPending(null); },
    },
  );
  const choose = (item: DistributionItem) => {
    const brokerId = choice[item.lead_id];
    if (!brokerId) return;
    if (followsRoulette(item.suggested_broker_id, brokerId)) send(item, brokerId, false);
    else setPending({ item, brokerId, brokerName: nameOf(brokerId) });
  };

  return (
    <section aria-labelledby="fila-nicole" className="rounded-2xl border border-orange-300 bg-card p-4 shadow-sm">
      <h2 id="fila-nicole" className="flex items-center gap-2 text-sm font-black tracking-tight">
        Leads da Nicole para distribuir <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[11px] text-foreground">{items.length}</span>
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">A sugestão segue a roleta do dia. Sem distribuição em 15 minutos, o sistema envia ao próximo da roleta.</p>
      <ul className="mt-3 space-y-3">
        {items.map((item) => (
          <li key={item.lead_id} className="rounded-xl border border-border/70 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{item.name || "Cliente do WhatsApp"}{item.property_code ? <span className="ml-2 text-xs font-semibold text-muted-foreground">{item.property_code}</span> : null}</p>
                {item.summary ? <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground" title={item.summary}>{item.summary}</p> : null}
              </div>
              <span className="shrink-0 text-[11px] font-semibold text-muted-foreground">aguardando {waiting(item.minutes_waiting)}</span>
            </div>
            {canDistribute ? (
              <>
                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                  <div className="space-y-1">
                    <Label htmlFor={`dist-${item.lead_id}`} className="text-xs">Outro corretor (opcional)</Label>
                    <select id={`dist-${item.lead_id}`} className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm" value={choice[item.lead_id] ?? ""} onChange={(event) => setChoice((current) => ({ ...current, [item.lead_id]: event.target.value }))}>
                      <option value="">Escolher outro corretor…</option>
                      {(targets.data ?? []).map((target) => <option key={target.broker_id} value={target.broker_id}>{target.name}{target.in_roleta ? " · na roleta" : ""}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" className="h-11 rounded-xl" disabled={distribute.isPending || !choice[item.lead_id]} onClick={() => choose(item)}>Enviar ao escolhido</Button>
                    <Button type="button" className="h-11 rounded-xl bg-orange-500 font-bold text-foreground hover:bg-orange-400" disabled={distribute.isPending || !item.suggested_broker_id} onClick={() => item.suggested_broker_id && send(item, item.suggested_broker_id, false)}>
                      {distribute.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} {item.suggested_broker_name ? `Aceitar: ${item.suggested_broker_name}` : "Sem sugestão agora"}
                    </Button>
                  </div>
                </div>
                <div className="mt-2 space-y-1">
                  <Label htmlFor={`motivo-${item.lead_id}`} className="text-xs">Motivo (opcional)</Label>
                  <Textarea id={`motivo-${item.lead_id}`} rows={1} maxLength={300} className="text-xs" placeholder="Ex.: cliente já conhecia este corretor" value={reasons[item.lead_id] ?? ""} onChange={(event) => setReasons((current) => ({ ...current, [item.lead_id]: event.target.value }))} />
                </div>
              </>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">Sugestão da roleta: {item.suggested_broker_name ?? "ninguém presente agora"}. A distribuição é feita pela secretária ou pelo gestor.</p>
            )}
          </li>
        ))}
      </ul>
      <AlertDialog open={Boolean(pending)} onOpenChange={(open) => { if (!open) setPending(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Fora da sugestão da roleta</AlertDialogTitle>
            <AlertDialogDescription>{pending ? confirmationText(pending.item.suggested_broker_name, pending.brokerName) : ""} A escolha fica registrada na auditoria.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => pending && send(pending.item, pending.brokerId, true)}>Sim, enviar para {pending?.brokerName}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
