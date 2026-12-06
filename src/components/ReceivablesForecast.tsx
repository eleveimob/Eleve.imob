import { useMoney } from "@/lib/privacyMode";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, Clock3, Loader2, TriangleAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { brl, dateBR, todayBrasiliaISO } from "@/lib/format";
import { buildReceivablesForecast, type ForecastCapture, type ForecastItem, type ForecastPayment, type ForecastSale } from "@/lib/receivablesForecast";

const db = supabase as any;
const RECEITA = "#159a68";

async function loadForecastSales(brokerId: string): Promise<ForecastSale[]> {
  const rpc = await db.rpc("my_receivables_forecast");
  if (!rpc.error) return (rpc.data ?? []).map((row: any) => ({ ...row, sale_value: Number(row.sale_value), commission_amount: row.commission_amount == null ? null : Number(row.commission_amount), commission_pct: row.commission_pct == null ? null : Number(row.commission_pct) }));
  // Sem a função do banco: usa as vendas próprias que o corretor já enxerga.
  const { data, error } = await db.from("sales").select("id, broker_id, fifty_broker_id, property_code, sale_value, status, commission_amount, commission_pct, commission_due_date").or(`broker_id.eq.${brokerId},fifty_broker_id.eq.${brokerId}`).not("commission_due_date", "is", null);
  if (error) return [];
  return (data ?? []).map((row: any) => ({ ...row, sale_value: Number(row.sale_value), commission_amount: row.commission_amount == null ? null : Number(row.commission_amount) }));
}

async function loadPayments(): Promise<ForecastPayment[]> {
  const year = new Date().getFullYear();
  const results = await Promise.all([year - 1, year].map((value) => db.rpc("my_financial_results", { _year: value, _month: null })));
  return results.flatMap((result: any) => (result.error ? [] : (result.data ?? []).map((row: any) => ({ sale_id: String(row.sale_id), payment_status: String(row.payment_status), own_amount: Number(row.own_amount), roles: Array.isArray(row.roles) ? row.roles.map(String) : [] }))));
}

async function loadCaptures(brokerId: string): Promise<ForecastCapture[]> {
  const { data, error } = await db.from("property_captures").select("property_code, broker_id, fifty_broker_id, coordinator_broker_id").eq("approval_status", "approved").eq("purpose", "sale").or(`broker_id.eq.${brokerId},fifty_broker_id.eq.${brokerId}`);
  return error ? [] : (data ?? []);
}

/** `days`: até quantos dias à frente a previsão olha (30 na lista do cartão; 365 na visão geral). */
export function useReceivablesForecast(brokerId: string | null, days = 30) {
  return useQuery({
    queryKey: ["receivables-forecast", brokerId, days],
    enabled: Boolean(brokerId),
    staleTime: 60_000,
    queryFn: async () => {
      const [sales, payments, captures] = await Promise.all([loadForecastSales(brokerId!), loadPayments(), loadCaptures(brokerId!)]);
      return buildReceivablesForecast({ brokerId: brokerId!, today: todayBrasiliaISO(), days, sales, payments, captures });
    },
  });
}

const monthShort = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
const weekday = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");

function ItemRow({ item }: { item: ForecastItem }) {
  const money = useMoney();
  return (
    <div className="flex items-center gap-4 px-5 py-3.5 sm:px-7">
      <div className={`flex w-14 shrink-0 flex-col items-center rounded-xl py-1.5 ${item.overdue ? "bg-rose-50 text-rose-700" : "bg-black/[0.05] text-foreground"}`}>
        <span className="text-lg font-black leading-none">{item.dueDate.slice(8, 10)}</span>
        <span className="text-[9px] font-bold uppercase">{monthShort(item.dueDate)}/{item.dueDate.slice(2, 4)} · {weekday(item.dueDate)}</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-foreground">Imóvel {item.propertyCode}</p>
        <p className="truncate text-[11px] text-muted-foreground">{item.roles.join(" · ")}</p>
      </div>
      <div className="text-right">
        <p className="num text-sm font-black" style={{ color: item.amount != null ? RECEITA : undefined }}>{item.amount != null ? money(item.amount) : "—"}</p>
        {item.confirmed ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700"><CheckCircle2 className="size-3" /> Confirmado</span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700" title="Calculado pela divisão padrão da comissão; o valor final é definido pelo gestor ao preparar o pagamento."><Clock3 className="size-3" /> {item.amount != null ? "Estimativa" : "Comissão não informada"}</span>
        )}
      </div>
    </div>
  );
}

/** Card do financeiro do corretor: o que ele deve receber nos próximos 30 dias. */
export function ReceivablesForecastCard({ brokerId }: { brokerId: string | null }) {
  const money = useMoney();
  const forecast = useReceivablesForecast(brokerId);
  const data = forecast.data;
  return (
    <section className="overflow-hidden rounded-[2rem] border border-black/[0.08] bg-card shadow-[0_25px_80px_-52px_rgba(4,29,61,.5)]">
      <div className="flex flex-col gap-4 border-b border-black/[0.07] px-5 py-5 sm:flex-row sm:items-end sm:justify-between sm:px-7">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.2em] text-orange-700 dark:text-orange-500"><CalendarClock className="size-3.5" /> Previsão de recebimentos</p>
          <h2 className="mt-1 text-xl font-black text-foreground">Próximos 30 dias</h2>
          <p className="mt-1 text-xs text-muted-foreground">Pela data em que a imobiliária recebe a comissão de cada venda{data ? ` (até ${dateBR(data.limit)})` : ""}.</p>
        </div>
        {data ? (
          <div className="text-left sm:text-right">
            <p className="num text-3xl font-black tracking-[-0.04em]" style={{ color: RECEITA }}>{money(data.upcomingTotal)}</p>
            <p className="text-[11px] text-muted-foreground">{data.upcoming.length} recebimento(s) previsto(s)</p>
          </div>
        ) : null}
      </div>
      {forecast.isLoading ? (
        <div className="flex justify-center p-12"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : data && data.items.length ? (
        <div>
          {data.upcoming.length ? <div className="divide-y divide-[#0b335c]/[0.06]">{data.upcoming.map((item) => <ItemRow key={item.saleId} item={item} />)}</div> : <p className="px-7 py-6 text-sm text-muted-foreground">Nenhum recebimento previsto para os próximos 30 dias.</p>}
          {data.overdue.length ? (
            <div className="border-t border-rose-100 bg-rose-50/40">
              <p className="flex items-center gap-1.5 px-5 pt-4 text-[11px] font-black uppercase tracking-[0.12em] text-rose-700 sm:px-7"><TriangleAlert className="size-3.5" /> Previsão vencida, ainda não paga · {money(data.overdueTotal)}</p>
              <div className="divide-y divide-rose-100">{data.overdue.map((item) => <ItemRow key={item.saleId} item={item} />)}</div>
            </div>
          ) : null}
          <p className="border-t border-black/[0.06] px-5 py-3 text-[11px] text-muted-foreground sm:px-7">“Confirmado” = pagamento já preparado pelo gestor. “Estimativa” = divisão padrão (vendedor 35%, captador 10% da comissão; metade em Fifty) até o gestor preparar o pagamento.</p>
        </div>
      ) : (
        <div className="px-7 py-10 text-center">
          <p className="text-sm font-semibold text-foreground">Nenhum recebimento previsto</p>
          <p className="mt-1 text-xs text-muted-foreground">A previsão aparece quando a venda tem a data de recebimento da comissão — o smart scan lê essa data do contrato ao registrar a venda.</p>
        </div>
      )}
    </section>
  );
}
