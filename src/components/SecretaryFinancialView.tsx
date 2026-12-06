import { useMemo, useState } from "react";
import { BadgeDollarSign, CheckCircle2, FileDown, Loader2, PenLine } from "lucide-react";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { FinancialPaymentDialog } from "@/components/FinancialPaymentDialog";
import { MonthNav, type Period } from "@/components/MonthNav";
import { RentalFinancialPanel } from "@/components/RentalFinancialPanel";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useAuthorizeFinancialPayment, useFinancialPayments, type FinancialPayment } from "@/lib/financial";
import { brl, dateBR } from "@/lib/format";
import { useBrokers, useSales } from "@/lib/queries";
import { paymentStage } from "@/lib/rbac";
import { isFiftySale, type Sale } from "@/lib/ranking";

const inPeriod = (iso: string, period: Period) => { const [year, month] = iso.split("-").map(Number); return year === period.year && month === period.month; };

/**
 * Financeiro da Secretária: vendas e locações assinadas. Ela GERA a autorização de pagamento, o Gestor ASSINA e só então ela PAGA.
 * Sem totais da imobiliária, despesas ou resultados (o banco também não entrega essas tabelas ao perfil).
 */
export function SecretaryFinancialView() {
  const now = new Date();
  const [period, setPeriod] = useState<Period>({ month: now.getMonth() + 1, year: now.getFullYear() });
  const sales = useSales();
  const brokers = useBrokers();
  const payments = useFinancialPayments(true);
  const pay = useAuthorizeFinancialPayment();
  const [selected, setSelected] = useState<Sale | null>(null);
  const [toPay, setToPay] = useState<{ sale: Sale; payment: FinancialPayment } | null>(null);

  const brokerMap = useMemo(() => new Map((brokers.data ?? []).map((broker) => [broker.id, broker])), [brokers.data]);
  const paymentBySale = useMemo(() => new Map((payments.data ?? []).map((payment) => [payment.sale_id, payment])), [payments.data]);
  const monthSales = useMemo(() => (sales.data ?? []).filter((sale) => sale.status === "signed" && inPeriod(sale.sale_date, period)).sort((a, b) => b.sale_date.localeCompare(a.sale_date)), [sales.data, period]);
  const loading = sales.isLoading || payments.isLoading;

  return (
    <div className="space-y-6 pb-8">
      <header className="relative overflow-hidden rounded-[2rem] bg-[#050b16] px-6 py-7 text-white sm:px-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-orange-500/20 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-300">Financeiro · Secretária</p>
            <h1 className="mt-2 text-3xl font-black tracking-[-0.04em]">Vendas e locações assinadas</h1>
            <p className="mt-2 max-w-xl text-sm text-white/65">Gere a autorização de pagamento. O Gestor assina e, depois da assinatura, você registra o pagamento.</p>
          </div>
          <div className="rounded-2xl bg-card p-0.5 text-foreground"><MonthNav value={period} onChange={setPeriod} /></div>
        </div>
      </header>

      <section className="surface overflow-hidden">
        <div className="border-b border-black/[0.06] px-5 py-4"><h2 className="text-sm font-black">Vendas assinadas do mês ({monthSales.length})</h2></div>
        {loading ? <div className="flex justify-center p-12"><Loader2 className="size-5 animate-spin" /></div> : monthSales.length ? (
          <div className="space-y-2 p-3 sm:p-4">
            {monthSales.map((sale) => {
              const seller = brokerMap.get(sale.broker_id);
              const payment = paymentBySale.get(sale.id);
              const stage = payment ? paymentStage(payment) : null;
              return (
                <div key={sale.id} className="flex flex-col gap-3 rounded-2xl border border-black/[0.07] bg-card px-4 py-3.5 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <BrokerAvatar name={seller?.name ?? "Corretor"} photoUrl={seller?.photo_url ?? null} className="size-10 shrink-0" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black">Imóvel {sale.property_code}{isFiftySale(sale) ? " · Fifty" : ""}</p>
                      <p className="truncate text-xs text-muted-foreground">{seller?.name ?? "Corretor"} · {dateBR(sale.sale_date)} · {brl(sale.sale_value)}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {stage === "paid" ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1.5 text-[10px] font-black uppercase text-emerald-700"><CheckCircle2 className="size-3.5" /> Paga {payment?.paid_at ? `em ${dateBR(payment.paid_at)}` : ""}</span>
                      : stage === "signed" && payment ? <Button className="rounded-xl bg-black hover:bg-zinc-900" disabled={pay.isPending} onClick={() => setToPay({ sale, payment })}><BadgeDollarSign className="size-4" /> Registrar pagamento</Button>
                      : stage === "generated" ? <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 px-3 py-1.5 text-[10px] font-black uppercase text-orange-700"><PenLine className="size-3.5" /> Aguardando assinatura do Gestor</span>
                      : <Button className="rounded-xl bg-black hover:bg-zinc-900" onClick={() => setSelected(sale)}><FileDown className="size-4" /> Gerar autorização</Button>}
                  </div>
                </div>
              );
            })}
          </div>
        ) : <p className="p-10 text-center text-sm text-muted-foreground">Nenhuma venda assinada neste mês.</p>}
      </section>

      <RentalFinancialPanel month={period.month} year={period.year} mode="operational" />

      {selected ? <FinancialPaymentDialog key={selected.id} sale={selected} brokers={brokers.data ?? []} capture={null} onClose={() => setSelected(null)} /> : null}

      <AlertDialog open={Boolean(toPay)} onOpenChange={(open) => !open && setToPay(null)}>
        <AlertDialogContent className="rounded-[1.6rem]">
          <AlertDialogHeader>
            <AlertDialogTitle>Registrar o pagamento?</AlertDialogTitle>
            <AlertDialogDescription>A autorização do imóvel <strong>{toPay?.sale.property_code}</strong> já foi assinada pelo Gestor. Ao confirmar, a venda fica marcada como <strong>paga</strong>.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancelar</AlertDialogCancel>
            <AlertDialogAction className="rounded-xl bg-black text-white hover:bg-zinc-900" onClick={() => {
              const target = toPay;
              setToPay(null);
              if (target) pay.mutate(target.sale.id, { onSuccess: () => toast.success("Pagamento registrado."), onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível registrar o pagamento.") });
            }}>Sim, registrar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
