import { useEffect, useState } from "react";
import { Link2, Link2Off, Loader2, Trash2, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAccessAccounts, useDeleteAccessAccount, useLinkUserToBroker, type AccessAccount } from "@/lib/accessReview";
import type { Broker } from "@/lib/ranking";

const STATUS_LABEL: Record<string, { label: string; className: string }> = {
  approved: { label: "Aprovada", className: "bg-emerald-500/10 text-emerald-700" },
  pending: { label: "Aguardando", className: "bg-amber-500/10 text-amber-700" },
  rejected: { label: "Recusada", className: "bg-rose-500/10 text-rose-700" },
};

function AccountRow({ account, brokers, accounts }: { account: AccessAccount; brokers: Broker[]; accounts: AccessAccount[] }) {
  const link = useLinkUserToBroker();
  const remove = useDeleteAccessAccount();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selected, setSelected] = useState(account.broker_id ?? "");
  useEffect(() => setSelected(account.broker_id ?? ""), [account.broker_id]);

  const takenBy = new Map(accounts.filter((a) => a.broker_id && a.id !== account.id).map((a) => [a.broker_id as string, a]));
  const status = STATUS_LABEL[account.access_status] ?? STATUS_LABEL.pending;
  const linkedBroker = brokers.find((b) => b.id === account.broker_id);
  const changed = selected !== (account.broker_id ?? "");

  function run(brokerId: string | null, success: string) {
    link.mutate(
      { userId: account.id, brokerId },
      {
        onSuccess: () => toast.success(success),
        onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o vínculo."),
      },
    );
  }

  return (
    <div className="grid gap-3 rounded-2xl border border-border/70 bg-background/70 p-4 lg:grid-cols-[1.2fr_1.4fr_auto] lg:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-semibold text-foreground">{account.full_name || "Sem nome"}</p>
          <span className={`rounded-full px-2.5 py-0.5 text-[9px] font-black uppercase ${status.className}`}>{status.label}</span>
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{account.email}</p>
        <p className="mt-1 text-[11px] font-semibold text-orange-500">
          {linkedBroker ? `Vinculada a ${linkedBroker.name}` : "Sem corretor vinculado — não enxerga nenhum dado"}
        </p>
      </div>

      <Select value={selected} onValueChange={setSelected}>
        <SelectTrigger className="h-10 rounded-xl bg-card">
          <SelectValue placeholder="Escolha o corretor cadastrado" />
        </SelectTrigger>
        <SelectContent>
          {brokers.map((broker) => {
            const owner = takenBy.get(broker.id);
            return (
              <SelectItem key={broker.id} value={broker.id} disabled={Boolean(owner)}>
                {broker.name}
                {owner ? ` — já vinculado a ${owner.email}` : ""}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="rounded-xl bg-black"
          disabled={!selected || !changed || link.isPending}
          onClick={() => run(selected, "Conta vinculada ao corretor.")}
        >
          {link.isPending ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />} Vincular
        </Button>
        {account.broker_id ? (
          <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={link.isPending} onClick={() => run(null, "Vínculo removido.")}>
            <Link2Off className="size-4" /> Desvincular
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" className="rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800" disabled={remove.isPending} onClick={() => setConfirmOpen(true)}>
          {remove.isPending ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />} Excluir conta
        </Button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir a conta de {account.full_name || account.email || "este usuário"}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>O login <strong>{account.email}</strong> e o perfil de acesso serão apagados definitivamente. A pessoa não conseguirá mais entrar com essa conta (pode criar outra depois, se for o caso).</p>
                <p>O cadastro do corretor, as vendas, captações, propostas e o financeiro <strong>não</strong> são apagados.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 hover:bg-rose-700"
              onClick={() => remove.mutate(account.id, { onSuccess: () => toast.success("Conta excluída."), onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível excluir a conta.") })}
            >
              Excluir definitivamente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function AccountLinkingPanel({ brokers }: { brokers: Broker[] }) {
  const accounts = useAccessAccounts();
  const all = accounts.data ?? [];
  // Contas já aprovadas saem da lista; ficam acessíveis só pelo botão "Mostrar contas aprovadas".
  const isApproved = (account: AccessAccount) => account.access_status === "approved" || account.approved;
  const pending = all.filter((account) => !isApproved(account));
  const approved = all.filter(isApproved);
  const [showApproved, setShowApproved] = useState(false);
  // Vindo de Preferências → "Contas e acessos": rola até o painel quando as contas terminam de carregar.
  useEffect(() => {
    if (accounts.isSuccess && window.location.hash === "#contas") document.getElementById("contas")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [accounts.isSuccess]);

  // Sem contas aguardando vínculo, o módulo inteiro fica oculto.
  if (accounts.isLoading || !pending.length) return null;

  return (
    <section id="contas" className="scroll-mt-24 overflow-hidden rounded-[1.8rem] border border-border/70 bg-card shadow-[0_20px_65px_-45px_rgba(15,23,42,.5)]">
      <div className="flex items-center justify-between gap-4 border-b border-border/70 bg-gradient-to-r from-primary/[0.04] to-accent/[0.04] px-5 py-5 sm:px-6">
        <div>
          <p className="text-sm font-semibold">Vínculo de contas com corretores</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Quando um corretor cria a conta e faz login, vincule-a ao cadastro dele. A partir daí ele vê somente as próprias vendas, captações, metas e financeiro.
          </p>
        </div>
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/10">
          <UserRoundCheck className="size-5 text-accent" />
        </div>
      </div>
      <div className="space-y-3 p-4 sm:p-5">
        {accounts.isLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            {pending.length ? (
              pending.map((account) => <AccountRow key={account.id} account={account} brokers={brokers} accounts={all} />)
            ) : (
              <p className="py-6 text-center text-xs text-muted-foreground">Nenhuma conta aguardando vínculo.</p>
            )}
            {approved.length ? (
              <div className="pt-1">
                <button type="button" onClick={() => setShowApproved((value) => !value)} className="text-xs font-bold text-orange-500 hover:underline">
                  {showApproved ? "Ocultar contas aprovadas" : `Mostrar contas aprovadas (${approved.length})`}
                </button>
                {showApproved ? <div className="mt-3 space-y-3">{approved.map((account) => <AccountRow key={account.id} account={account} brokers={brokers} accounts={all} />)}</div> : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
