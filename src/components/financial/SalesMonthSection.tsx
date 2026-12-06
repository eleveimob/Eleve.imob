// Tabela e cartões de "Vendas do mês" do Financeiro. Saiu de src/routes/_authenticated/financeiro.tsx sem mudar o comportamento;
// o estado e as consultas continuam na página, que entrega aqui o que a seção precisa.
import {
  BadgeDollarSign,
  CheckCircle2,
  Clock3,
  Download,
  FileDown,
  Loader2,
  ReceiptText,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Button } from "@/components/ui/button";
import { brl, dateBR, monthLabel } from "@/lib/format";
import { isFiftySale, type Sale } from "@/lib/ranking";
import type { FinancialPayment } from "@/lib/financial";
import { DueLine } from "@/components/financial/FinancialBits";

export type PaymentFilter = "all" | "pending" | "awaiting" | "paid";

type Props = {
  exportSpreadsheet: () => void;
  exportReceipts: (sale: Sale, payment: FinancialPayment) => Promise<void>;
  exportAuthorization: (sale: Sale, payment: FinancialPayment) => Promise<void>;
  repasses: any;
  period: any;
  setToReset: any;
  paymentFilter: any;
  setPaymentFilter: any;
  brokers: any;
  sales: any;
  payments: any;
  paymentAllocations: any;
  authorize: any;
  signAuthorization: any;
  paymentBySale: any;
  monthSales: Sale[];
  paidPayments: any;
  awaitingAuthorization: any;
  pendingPreparationCount: any;
  today: any;
  visibleSales: Sale[];
  brokerMap: any;
};

export function SalesMonthSection({
  exportSpreadsheet,
  exportReceipts,
  exportAuthorization,
  repasses,
  period,
  setToReset,
  paymentFilter,
  setPaymentFilter,
  brokers,
  sales,
  payments,
  paymentAllocations,
  authorize,
  signAuthorization,
  paymentBySale,
  monthSales,
  paidPayments,
  awaitingAuthorization,
  pendingPreparationCount,
  today,
  visibleSales,
  brokerMap,
}: Props) {
  return (
    <section
      id="pagamentos"
      className="scroll-mt-24 overflow-hidden rounded-[2.15rem] border border-black/[0.08] bg-card shadow-[0_30px_90px_-58px_rgba(4,29,61,.62)]"
    >
      <div className="relative overflow-hidden border-b border-white/10 eleve-hero px-5 py-6 text-white sm:px-7">
        <div className="pointer-events-none absolute -right-16 -top-20 size-52 rounded-full bg-orange-300/10 blur-3xl" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-200/75">
              Fluxo de vendas
            </p>
            <h2 className="mt-1 text-2xl font-black tracking-[-0.035em]">Vendas do mês</h2>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-white/52">
              Vendas assinadas de {monthLabel(period.month, period.year)}: gere a autorização de
              pagamento, pague e emita os comprovantes de corretores, captador e gerente.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[9px] font-black uppercase tracking-[0.1em]">
            {(
              [
                ["all", `${monthSales.length} todas`, "border-white/20 bg-white/10 text-white"],
                [
                  "pending",
                  `${pendingPreparationCount} sem autorização`,
                  "border-amber-300/15 bg-amber-300/10 text-amber-200",
                ],
                [
                  "awaiting",
                  `${awaitingAuthorization.length} a pagar`,
                  "border-orange-300/15 bg-orange-300/10 text-orange-100",
                ],
                [
                  "paid",
                  `${paidPayments.length} pagas`,
                  "border-emerald-300/15 bg-emerald-300/10 text-emerald-200",
                ],
              ] as Array<[PaymentFilter, string, string]>
            ).map(([value, label, tone]) => (
              <button
                key={value}
                type="button"
                aria-pressed={paymentFilter === value}
                onClick={() => setPaymentFilter(value)}
                className={`rounded-full border px-3 py-1.5 transition ${tone} ${paymentFilter === value ? "ring-2 ring-white/70" : "opacity-80 hover:opacity-100"}`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void exportSpreadsheet()}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-white transition hover:bg-white/20"
            >
              <Download className="size-3" /> Exportar Excel
            </button>
          </div>
        </div>
      </div>

      {sales.isLoading || brokers.isLoading || payments.isLoading ? (
        <div className="flex items-center justify-center p-20">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : payments.isError ? (
        <div className="p-14 text-center">
          <p className="text-sm font-bold text-foreground">
            O fluxo financeiro atualizado ainda não está disponível no banco.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Execute o SQL mais recente do módulo Fifty no Lovable Cloud.
          </p>
        </div>
      ) : monthSales.length && !visibleSales.length ? (
        <div className="p-12 text-center">
          <p className="text-sm font-bold text-foreground">Nenhuma venda neste filtro</p>
          <button
            type="button"
            className="mt-2 text-xs font-bold text-orange-500 underline"
            onClick={() => setPaymentFilter("all")}
          >
            Mostrar todas
          </button>
        </div>
      ) : monthSales.length ? (
        <div className="space-y-2 p-3 sm:p-4">
          {visibleSales.map((sale) => {
            const seller = brokerMap.get(sale.broker_id);
            const seller2 = sale.fifty_broker_id ? brokerMap.get(sale.fifty_broker_id) : undefined;
            const payment = paymentBySale.get(sale.id);
            const isPaid = payment?.payment_status === "paid";
            const isAwaiting = payment?.payment_status === "authorization_generated";
            const authorizingThisSale = authorize.isPending && authorize.variables === sale.id;
            return (
              <div
                key={sale.id}
                className="grid gap-4 rounded-[1.45rem] border border-black/[0.075] bg-[linear-gradient(135deg,#ffffff_0%,#fbfdff_100%)] px-4 py-4 shadow-[0_14px_35px_-32px_rgba(4,29,61,.6)] transition duration-200 hover:-translate-y-px hover:border-orange-500/20 hover:shadow-[0_20px_45px_-34px_rgba(4,29,61,.72)] sm:px-5 lg:grid-cols-[minmax(0,1.35fr)_10rem_12rem_minmax(18rem,auto)] lg:items-center"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <BrokerAvatar
                    name={seller?.name ?? "Corretor"}
                    photoUrl={seller?.photo_url ?? null}
                    className="size-11 shrink-0 ring-4 ring-black/[0.04]"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-black text-foreground">
                        Imóvel {sale.property_code}
                      </p>
                      {isFiftySale(sale) ? (
                        <span className="rounded-full bg-orange-500/10 px-2 py-0.5 text-[8px] font-black uppercase text-orange-500">
                          Fifty venda
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      {isFiftySale(sale)
                        ? `${seller?.name ?? "—"} + ${seller2?.name ?? "—"}`
                        : (seller?.name ?? "Corretor")}{" "}
                      · {dateBR(sale.sale_date)}
                    </p>
                  </div>
                </div>
                <div>
                  <p className="text-[8px] font-black uppercase tracking-[0.13em] text-muted-foreground">
                    Valor da venda
                  </p>
                  <p className="num mt-1 text-sm font-black text-zinc-900">
                    {brl(sale.sale_value)}
                  </p>
                </div>
                <div>
                  {isPaid && payment ? (
                    <div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.08em] text-emerald-700">
                        <CheckCircle2 className="size-3" /> Pago
                      </span>
                      <p className="mt-1.5 text-[10px] text-muted-foreground">
                        Pago em {payment.paid_at ? dateBR(payment.paid_at) : "—"}
                      </p>
                    </div>
                  ) : isAwaiting && payment ? (
                    <div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.08em] text-orange-700 dark:text-orange-500">
                        <FileDown className="size-3" /> Autorização gerada
                      </span>
                      <p className="mt-1.5 text-[10px] text-muted-foreground">
                        Comissão: {brl(payment.brokerage_commission_amount)} · aguardando pagamento
                      </p>
                    </div>
                  ) : (
                    <div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.08em] text-amber-700">
                        <Clock3 className="size-3" /> Sem autorização
                      </span>
                      {sale.commission_due_date ? (
                        <DueLine due={sale.commission_due_date} today={today} />
                      ) : (
                        <p className="mt-1.5 text-[10px] text-muted-foreground">
                          Sem data de recebimento
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  {isPaid && payment ? (
                    <>
                      <Button
                        variant="outline"
                        className="rounded-xl"
                        onClick={() => void exportReceipts(sale, payment)}
                      >
                        <FileDown className="size-4" /> Comprovantes
                      </Button>
                      <Button
                        variant="outline"
                        className="rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                        onClick={() => setToReset({ sale, payment })}
                      >
                        <RotateCcw className="size-4" /> Desfazer
                      </Button>
                    </>
                  ) : isAwaiting && payment ? (
                    <>
                      <Button
                        variant="outline"
                        className="rounded-xl"
                        onClick={() => void exportAuthorization(sale, payment)}
                      >
                        <FileDown className="size-4" /> Autorização (PDF)
                      </Button>
                      {payment.signed_at ? (
                        <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-700">
                          <CheckCircle2 className="size-4" /> Assinada · aguardando a Secretária
                          pagar
                        </span>
                      ) : (
                        <Button
                          className="rounded-xl bg-black hover:bg-zinc-900"
                          disabled={signAuthorization.isPending}
                          onClick={() =>
                            signAuthorization.mutate(sale.id, {
                              onSuccess: () =>
                                toast.success(
                                  "Autorização assinada. A Secretária já pode registrar o pagamento.",
                                ),
                              onError: (error: unknown) =>
                                toast.error(
                                  error instanceof Error
                                    ? error.message
                                    : "Não foi possível assinar a autorização.",
                                ),
                            })
                          }
                        >
                          {signAuthorization.isPending &&
                          signAuthorization.variables === sale.id ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <BadgeDollarSign className="size-4" />
                          )}{" "}
                          Assinar autorização
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        className="rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                        onClick={() => setToReset({ sale, payment })}
                      >
                        <RotateCcw className="size-4" /> Desfazer
                      </Button>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-700">
                      <Clock3 className="size-4" /> Aguardando a Secretária gerar a autorização
                    </span>
                  )}
                </div>
                {payment ? (
                  <details className="lg:col-span-full rounded-xl border border-orange-500/15 bg-orange-50/40 p-3">
                    <summary className="cursor-pointer text-xs font-bold text-foreground">
                      Participantes e valores dos repasses
                    </summary>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {(paymentAllocations.data ?? [])
                        .filter((share: { payment_id: string }) => share.payment_id === payment.id)
                        .map((share: { payment_id: string; [key: string]: any }) => (
                          <div
                            key={share.payment_id + share.broker_id + share.role}
                            className="rounded-lg bg-card p-3 text-xs"
                          >
                            <p className="font-bold">
                              {brokerMap.get(share.broker_id)?.name ?? "Corretor"}
                            </p>
                            <p className="mt-1 text-muted-foreground">
                              {share.role === "venda"
                                ? "Venda"
                                : share.role === "captacao"
                                  ? "Captação"
                                  : share.role === "coordenacao"
                                    ? "Coordenação"
                                    : "Gerência"}
                            </p>
                            <p className="mt-1 font-black text-orange-700">
                              {brl(Number(share.amount))}
                            </p>
                          </div>
                        ))}
                      {paymentAllocations.isLoading ? (
                        <p className="text-xs text-muted-foreground">Carregando participações…</p>
                      ) : null}
                    </div>
                    <p className="mt-2 text-[10px] text-muted-foreground">
                      Os valores são parcelas dos repasses existentes, não novas comissões. A soma
                      por função permanece inalterada.
                    </p>
                  </details>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-16 text-center">
          <ReceiptText className="mx-auto size-6 text-muted-foreground" />
          <p className="mt-4 text-sm font-bold text-foreground">Nenhuma venda assinada neste mês</p>
          <p className="mt-1 text-xs text-muted-foreground">
            As vendas aparecem aqui quando assinadas ou quando a comissão prevista cai no mês.
          </p>
        </div>
      )}
    </section>
  );
}
