import { useState } from "react";
import { BadgeDollarSign, FileDown, Gift, Loader2, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormField, FormFooter, SubmitButton, formShellClass } from "@/components/ui/form-layout";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useGenerateFinancialAuthorization } from "@/lib/financial";
import type * as LazyModule_financialPdf from "@/lib/financialPdf";
import { brl, dateBR } from "@/lib/format";
import type { PropertyCapture } from "@/lib/management";
import { getSaleContractUrl } from "@/lib/queries";
import { isFiftySale, type Broker, type Sale } from "@/lib/ranking";

// Geradores de PDF carregados só no clique (o jsPDF não pesa na abertura da página).
const exportPaymentAuthorization = (...args: Parameters<typeof LazyModule_financialPdf.exportPaymentAuthorization>) => import("@/lib/financialPdf").then((module) => module.exportPaymentAuthorization(...args));

export function FinancialPaymentDialog({
  sale,
  brokers,
  capture,
  onClose,
}: {
  sale: Sale;
  brokers: Broker[];
  capture: PropertyCapture | null;
  onClose: () => void;
}) {
  const seller = brokers.find((broker) => broker.id === sale.broker_id);
  const seller2 = isFiftySale(sale) && sale.fifty_broker_id
    ? brokers.find((broker) => broker.id === sale.fifty_broker_id)
    : undefined;
  const captureAny = capture as (PropertyCapture & { is_fifty?: boolean; fifty_broker_id?: string | null }) | null;
  const suggestedCaptorId = captureAny?.broker_id ?? "";
  const suggestedCaptor2Id = captureAny?.is_fifty && captureAny.fifty_broker_id ? captureAny.fifty_broker_id : "";
  const defaultManager = brokers.find((broker) => broker.name.trim().toLowerCase() === "arthur barcellos")?.id ?? "";

  const contractPct = (() => {
    const amount = Number(sale.commission_amount ?? 0);
    if (amount > 0 && sale.sale_value > 0) return Number(((amount / sale.sale_value) * 100).toFixed(6));
    return Number(sale.commission_pct ?? 0) > 0 ? Number(sale.commission_pct) : 0;
  })();
  const [commissionPct, setCommissionPct] = useState(() => (contractPct > 0 ? String(contractPct).replace(".", ",") : ""));
  const [hasPrize, setHasPrize] = useState(false);
  const [prizeValue, setPrizeValue] = useState("");
  const [captorId, setCaptorId] = useState(suggestedCaptorId);
  const [captor2Id, setCaptor2Id] = useState(suggestedCaptor2Id);
  const [managerId, setManagerId] = useState(defaultManager);
  const generate = useGenerateFinancialAuthorization();

  const pct = Number(commissionPct.replace(",", ".")) || 0;
  const prizeAmount = hasPrize ? Math.max(0, Number(prizeValue.replace(",", ".")) || 0) : 0;
  const commission = sale.sale_value * (pct / 100);
  const sellerPool = commission * 0.35;
  const hasCoordinator = Boolean(sale.coordinator_broker_id);
  const coordinator = brokers.find((b) => b.id === sale.coordinator_broker_id);
  const captorPool = commission * (hasCoordinator ? 0.05 : 0.10);
  const coordinationAmount = hasCoordinator ? Math.round(commission * 0.05 * 100) / 100 : 0;
  const sellerFifty = Boolean(seller2);
  const captorFifty = Boolean(captor2Id);

  const sellerCommissionAmount = sellerFifty ? sellerPool / 2 : sellerPool;
  const sellerCommissionAmount2 = sellerFifty ? sellerPool / 2 : 0;
  const sellerPrizeAmount = sellerFifty ? Math.round((prizeAmount / 2) * 100) / 100 : prizeAmount;
  const sellerPrizeAmount2 = sellerFifty ? prizeAmount - sellerPrizeAmount : 0;
  const sellerAmount = sellerCommissionAmount + sellerPrizeAmount;
  const sellerAmount2 = sellerCommissionAmount2 + sellerPrizeAmount2;

  const captorAmount = captorFifty ? captorPool / 2 : captorPool;
  const captorAmount2 = captorFifty ? captorPool / 2 : 0;
  const managerAmount = commission * 0.05;
  const companyNet = commission - sellerAmount - sellerAmount2 - captorAmount - captorAmount2 - managerAmount - coordinationAmount;
  const netOk = companyNet >= -0.005;
  const valid = (!hasCoordinator || Boolean(coordinator)) && pct > 0 && pct <= 100
    && netOk
    && Boolean(captorId)
    && Boolean(managerId)
    && (!captor2Id || captor2Id !== captorId)
    && (!hasPrize || prizeAmount > 0);

  function submit() {
    if (!valid) {
      toast.error(hasPrize && prizeAmount <= 0
        ? "Informe um valor de premiação maior que zero."
        : "Informe a comissão e os responsáveis corretamente. Em um Fifty de captação, os captadores precisam ser diferentes.");
      return;
    }

    generate.mutate({
      saleId: sale.id,
      commissionPct: pct,
      sellerPrizeAmount: prizeAmount,
      captorBrokerId: captorId,
      captorBroker2Id: captor2Id || null,
      managerBrokerId: managerId,
    }, {
      onSuccess: async (payment) => {
        const captor = brokers.find((broker) => broker.id === payment.captor_broker_id);
        const captor2 = payment.captor_broker_2_id ? brokers.find((broker) => broker.id === payment.captor_broker_2_id) : undefined;
        const manager = brokers.find((broker) => broker.id === payment.manager_broker_id);
        try {
          await exportPaymentAuthorization({ sale, payment, seller, seller2, captor, captor2, manager });
          toast.success(payment.seller_prize_amount > 0
            ? "Autorização gerada com a premiação do vendedor."
            : "Autorização de pagamento gerada com sucesso.");
        } catch {
          toast.warning("Autorização registrada, mas o PDF não pôde ser gerado.");
        }
        onClose();
      },
      onError: (error) => {
        const message = error instanceof Error ? error.message : "Não foi possível gerar a autorização de pagamento.";
        toast.error(message.includes("company_net_nonnegative") ? "A premiação e os repasses ultrapassam a comissão: o resultado da ELEVE ficaria negativo. Reduza a premiação." : message.includes("financial_payments_reconciles") ? "Os valores não fecham com a comissão. Revise os dados e tente novamente." : message.includes("duplicate key") || message.includes("já possui") ? "Esta venda já possui autorização de pagamento. Atualize a página." : message);
      },
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <FormDialogContent size="lg">
        <FormDialogHeader
          eyebrow={<><BadgeDollarSign className="size-3.5" /> Preparar autorização</>}
          title={`Venda ${sale.property_code}`}
          description={`${dateBR(sale.sale_date)} · ${brl(sale.sale_value)} · ${sellerFifty ? `Fifty: ${seller?.name ?? "—"} + ${seller2?.name ?? "—"}` : `vendedor: ${seller?.name ?? "—"}`}`}
        />
        <div className={formShellClass}>
        <FormBody className="space-y-6">
          {sale.seller_name || sale.buyer_name || sale.property_address || sale.contract_path ? (
            <section className="grid gap-3 rounded-[1.35rem] border border-orange-500/15 bg-orange-500/[0.04] p-5 sm:grid-cols-3">
              <div><p className="text-[8px] font-black uppercase tracking-[0.12em] text-muted-foreground">Vendedor do imóvel</p><p className="mt-1 text-sm font-semibold text-foreground">{sale.seller_name || "—"}</p></div>
              <div><p className="text-[8px] font-black uppercase tracking-[0.12em] text-muted-foreground">Comprador</p><p className="mt-1 text-sm font-semibold text-foreground">{sale.buyer_name || "—"}</p></div>
              <div><p className="text-[8px] font-black uppercase tracking-[0.12em] text-muted-foreground">Endereço do imóvel</p><p className="mt-1 text-sm font-semibold text-foreground">{sale.property_address || "—"}</p>{sale.contract_path ? <button type="button" className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-accent underline" onClick={() => void getSaleContractUrl(sale.contract_path!).then((url) => window.open(url, "_blank", "noopener")).catch(() => toast.error("Não foi possível abrir o contrato."))}><Paperclip className="size-3" /> Ver contrato anexado</button> : null}</div>
            </section>
          ) : null}

          <section className="rounded-[1.35rem] border border-border bg-muted/40 p-5">
            <div className="grid gap-4 sm:grid-cols-[1fr_1.2fr] sm:items-end">
              <div>
                <FormField label={<>Comissão da imobiliária (%){sale.commission_pct ? <span className="ml-1.5 font-normal text-accent">· do contrato</span> : null}</>} htmlFor="commission-pct" required>
                  <Input id="commission-pct" inputMode="decimal" value={commissionPct} onChange={(event) => setCommissionPct(event.target.value)} placeholder="Ex.: 6" />
                </FormField>
              </div>
              <div className="rounded-xl border border-border bg-card px-4 py-3 text-foreground">
                <p className="text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground">Comissão calculada</p>
                <p className="num mt-1 text-xl font-black text-accent">{brl(commission)}</p>
              </div>
            </div>
            {contractPct > 0 && pct > 0 && Math.abs(pct - contractPct) > 0.01 ? (
              <p className="mt-3 rounded-xl bg-warning/15 px-3 py-2 text-xs font-semibold text-foreground">Atenção: o contrato indica {contractPct.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%, mas você informou {pct.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%.</p>
            ) : null}
            {!netOk ? (
              <p className="mt-3 rounded-xl bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">Os repasses e a premiação ({brl(sellerAmount + sellerAmount2 + captorAmount + captorAmount2 + managerAmount + coordinationAmount)}) ultrapassam a comissão: o resultado da ELEVE ficaria negativo ({brl(companyNet)}). Reduza a premiação.</p>
            ) : null}
          </section>

          <section className="rounded-[1.35rem] border border-amber-300/35 bg-gradient-to-br from-warning/10 to-transparent p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-700"><Gift className="size-4" /></div>
                <div>
                  <p className="text-xs font-black text-foreground">Premiação do corretor vendedor</p>
                  <p className="mt-1 max-w-md text-[11px] leading-relaxed text-muted-foreground">
                    Valor adicional pago somente ao vendedor. {sellerFifty ? "Nesta venda Fifty, a premiação será dividida igualmente entre os dois vendedores." : "Captador e gerente não participam desta premiação."}
                  </p>
                </div>
              </div>
              <div className="inline-flex shrink-0 rounded-xl border border-amber-300/40 bg-card p-1">
                <button type="button" onClick={() => { setHasPrize(false); setPrizeValue(""); }} className={`rounded-lg px-3 py-2 text-[10px] font-black uppercase tracking-[0.08em] transition ${!hasPrize ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary"}`}>Sem premiação</button>
                <button type="button" onClick={() => setHasPrize(true)} className={`rounded-lg px-3 py-2 text-[10px] font-black uppercase tracking-[0.08em] transition ${hasPrize ? "bg-amber-500 text-white" : "text-muted-foreground hover:bg-secondary"}`}>Com premiação</button>
              </div>
            </div>

            {hasPrize ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr]">
                <div>
                  <FormField label="Valor da premiação" htmlFor="seller-prize" required>
                    <CurrencyInput id="seller-prize" value={prizeValue} onChange={setPrizeValue} />
                  </FormField>
                </div>
                <div className="rounded-xl border border-amber-300/30 bg-card px-4 py-3">
                  <p className="text-[8px] font-black uppercase tracking-[0.1em] text-muted-foreground">Repasse da premiação</p>
                  {sellerFifty ? (
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <div><p className="truncate text-[10px] text-muted-foreground">{seller?.name ?? "Vendedor 1"}</p><p className="num mt-0.5 text-sm font-black text-amber-700">{brl(sellerPrizeAmount)}</p></div>
                      <div><p className="truncate text-[10px] text-muted-foreground">{seller2?.name ?? "Vendedor 2"}</p><p className="num mt-0.5 text-sm font-black text-amber-700">{brl(sellerPrizeAmount2)}</p></div>
                    </div>
                  ) : <p className="num mt-2 text-lg font-black text-amber-700">{brl(prizeAmount)}</p>}
                </div>
              </div>
            ) : null}
          </section>

          <section className="space-y-3">
            <div className="rounded-[1.2rem] border border-border bg-card p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div><p className="text-xs font-black text-foreground">Corretor vendedor</p><p className="mt-0.5 text-[10px] font-bold text-accent">35% da comissão {sellerFifty ? "· Fifty dividido igualmente" : ""}</p></div>
                {sellerFifty ? <span className="rounded-full bg-accent/10 px-2.5 py-1 text-[9px] font-black uppercase text-accent">Fifty</span> : null}
              </div>
              <div className="space-y-2">
                <ResponsibilityRow label={sellerFifty ? "Vendedor 1" : "Vendedor"} detail={sellerFifty ? "17,5% da comissão" : "35% da comissão"} brokerName={seller?.name ?? "—"} amount={sellerCommissionAmount} />
                {sellerFifty ? <ResponsibilityRow label="Vendedor 2" detail="17,5% da comissão" brokerName={seller2?.name ?? "—"} amount={sellerCommissionAmount2} /> : null}
                {prizeAmount > 0 ? <ResponsibilityRow label={sellerFifty ? "Premiação · vendedor 1" : "Premiação"} detail="Valor adicional exclusivo do vendedor" brokerName={seller?.name ?? "—"} amount={sellerPrizeAmount} prize /> : null}
                {sellerFifty && prizeAmount > 0 ? <ResponsibilityRow label="Premiação · vendedor 2" detail="Valor adicional exclusivo do vendedor" brokerName={seller2?.name ?? "—"} amount={sellerPrizeAmount2} prize /> : null}
              </div>
            </div>

            {captorFifty ? (
              <div className="rounded-[1.2rem] border border-border bg-card p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div><p className="text-xs font-black text-foreground">Captadores</p><p className="mt-0.5 text-[10px] font-bold text-accent">{hasCoordinator ? "5%" : "10%"} da comissão · Fifty dividido igualmente</p></div>
                  <span className="rounded-full bg-accent/10 px-2.5 py-1 text-[9px] font-black uppercase text-accent">Fifty</span>
                </div>
                <div className="space-y-2">
                  <ResponsibilitySelect label="Captador 1" percent={hasCoordinator ? "2,5%" : "5%"} value={captorId} onChange={setCaptorId} brokers={brokers.filter((broker) => broker.id !== captor2Id)} amount={captorAmount} placeholder="Selecione o captador" />
                  <ResponsibilitySelect label="Captador 2" percent={hasCoordinator ? "2,5%" : "5%"} value={captor2Id} onChange={setCaptor2Id} brokers={brokers.filter((broker) => broker.id !== captorId)} amount={captorAmount2} placeholder="Segundo captador" />
                </div>
              </div>
            ) : (
              <ResponsibilitySelect label="Captador" percent={hasCoordinator ? "5%" : "10%"} value={captorId} onChange={setCaptorId} brokers={brokers} amount={captorAmount} placeholder="Selecione o captador" />
            )}

            {hasCoordinator ? <ResponsibilityRow label="Coordenação" detail="5% da comissão de corretagem" brokerName={coordinator?.name ?? "Cadastro não encontrado"} amount={coordinationAmount} /> : null}
            <ResponsibilitySelect label="Gerente" percent="5%" value={managerId} onChange={setManagerId} brokers={brokers} amount={managerAmount} placeholder="Selecione o gerente" />
            <ResponsibilityRow label="Resultado líquido ELEVE" detail="Comissão após repasses e premiação" brokerName="ELEVE Gestão Imobiliária" amount={companyNet} company />
          </section>
          {hasCoordinator ? <p role="status" className="rounded-xl bg-success/10 p-3 text-xs text-foreground">Rateio validado: 5% da comissão para captação e 5% para coordenação. Sem duplicar a base de cálculo.</p> : null}
        </FormBody>
        <FormFooter status={generate.isPending ? "Gerando a autorização…" : !valid ? "Confira a comissão e os responsáveis para gerar." : null}>
          <CancelButton onClick={onClose} />
          <SubmitButton type="button" pending={generate.isPending} pendingLabel="Gerando…" disabled={!valid} onClick={submit}><FileDown className="size-4" /> Gerar autorização de pagamento</SubmitButton>
        </FormFooter>
        </div>
      </FormDialogContent>
    </Dialog>
  );
}

function ResponsibilityRow({
  label,
  detail,
  brokerName,
  amount,
  company = false,
  prize = false,
}: {
  label: string;
  detail: string;
  brokerName: string;
  amount: number;
  company?: boolean;
  prize?: boolean;
}) {
  const surface = company
    ? "border-orange-500/15 bg-orange-500/[0.045]"
    : prize
      ? "border-amber-300/35 bg-warning/10"
      : "border-border bg-muted/30";
  return <div className={`grid gap-3 rounded-xl border p-3.5 sm:grid-cols-[1fr_1.35fr_8rem] sm:items-center ${surface}`}><div><p className="text-xs font-black text-foreground">{label}</p><p className={`mt-0.5 text-[10px] font-bold ${prize ? "text-amber-700" : "text-accent"}`}>{detail}</p></div><p className="text-sm font-semibold text-[#526175]">{brokerName}</p><p className={`num text-right text-sm font-black ${prize ? "text-amber-700" : "text-zinc-900"}`}>{brl(amount)}</p></div>;
}

function ResponsibilitySelect({ label, percent, value, onChange, brokers, amount, placeholder }: { label: string; percent: string; value: string; onChange: (value: string) => void; brokers: Broker[]; amount: number; placeholder: string }) {
  return <div className="grid gap-3 rounded-xl border border-border bg-muted/30 p-3.5 sm:grid-cols-[1fr_1.35fr_8rem] sm:items-center"><div><p className="text-xs font-black text-foreground">{label}</p><p className="mt-0.5 text-[10px] font-bold text-accent">{percent} da comissão</p></div><Select value={value} onValueChange={onChange}><SelectTrigger className="h-10 rounded-xl bg-card"><SelectValue placeholder={placeholder} /></SelectTrigger><SelectContent>{brokers.map((broker) => <SelectItem key={broker.id} value={broker.id}>{broker.name}</SelectItem>)}</SelectContent></Select><p className="num text-right text-sm font-black text-zinc-900">{brl(amount)}</p></div>;
}
