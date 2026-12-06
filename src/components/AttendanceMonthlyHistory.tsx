import { useMemo, useState } from "react";
import { CalendarRange, FileDown, History, Loader2, Sparkles, UserCheck, UserRoundX, Waves } from "lucide-react";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Button } from "@/components/ui/button";
import {
  type AttendanceHistoryStatus,
  useAttendanceMonthlyReport,
} from "@/lib/attendanceHistory";
import type * as LazyModule_attendanceHistoryPdf from "@/lib/attendanceHistoryPdf";
import { MONTHS, monthLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

// Geradores de PDF carregados só no clique (o jsPDF não pesa na abertura da página).
const exportAttendanceMonthlyReportPdf = (...args: Parameters<typeof LazyModule_attendanceHistoryPdf.exportAttendanceMonthlyReportPdf>) => import("@/lib/attendanceHistoryPdf").then((module) => module.exportAttendanceMonthlyReportPdf(...args));

const STATUS_STYLE: Record<AttendanceHistoryStatus, string> = {
  present: "bg-emerald-500/10 text-emerald-800 ring-emerald-500/15",
  back_soon: "bg-violet-500/10 text-violet-800 ring-violet-500/15",
  visit: "bg-orange-500/10 text-orange-800 ring-orange-500/15",
  service: "bg-amber-500/10 text-amber-800 ring-amber-500/15",
  absent: "bg-rose-500/10 text-rose-800 ring-rose-500/15",
  not_registered: "bg-slate-500/10 text-slate-600 ring-slate-500/15",
};

const STATUS_LABEL: Record<AttendanceHistoryStatus, string> = {
  present: "Presente",
  back_soon: "Volta já",
  visit: "Em visita",
  service: "Atendimento",
  absent: "Ausente",
  not_registered: "Sem registro",
};

function StatusPill({ status }: { status: AttendanceHistoryStatus }) {
  return (
    <span className={cn("inline-flex rounded-full px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.08em] ring-1 ring-inset", STATUS_STYLE[status])}>
      {STATUS_LABEL[status]}
    </span>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone: "navy" | "teal" | "gold" | "rose" }) {
  return (
    <div className="relative overflow-hidden rounded-[1.35rem] border border-white/70 bg-white/75 px-4 py-4 shadow-[0_16px_40px_-30px_rgba(4,29,61,.35)] backdrop-blur">
      <div className={cn(
        "absolute inset-y-0 left-0 w-1",
        tone === "teal" && "bg-orange-500",
        tone === "gold" && "bg-amber-500",
        tone === "rose" && "bg-rose-500",
        tone === "navy" && "bg-zinc-900",
      )} />
      <p className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">{label}</p>
      <p className={cn(
        "num mt-2 text-2xl font-black",
        tone === "teal" && "text-orange-500",
        tone === "gold" && "text-amber-700",
        tone === "rose" && "text-rose-700",
        tone === "navy" && "text-zinc-900",
      )}>{value}</p>
    </div>
  );
}

export function AttendanceMonthlyHistory() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [exporting, setExporting] = useState(false);
  const report = useAttendanceMonthlyReport(month, year, true);

  const totals = useMemo(() => {
    const summary = report.data?.summary ?? [];
    return summary.reduce(
      (acc, item) => ({
        presence: acc.presence + item.presence_days,
        visits: acc.visits + item.visits,
        services: acc.services + item.services,
        absences: acc.absences + item.absence_days,
      }),
      { presence: 0, visits: 0, services: 0, absences: 0 },
    );
  }, [report.data?.summary]);

  const years = useMemo(() => {
    const current = now.getFullYear();
    return Array.from({ length: 7 }, (_, index) => current - index);
  }, []);

  async function handleExport() {
    if (!report.data || exporting) return;
    setExporting(true);
    try {
      await exportAttendanceMonthlyReportPdf(report.data);
      toast.success("Relatório mensal da roleta exportado em PDF.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o PDF.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="relative overflow-hidden rounded-[2rem] border border-[#d8e5ef] bg-gradient-to-br from-[#f5fbfd] via-white to-[#f2f7fc] shadow-[0_28px_80px_-55px_rgba(4,29,61,.45)]">
      <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-orange-300/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 left-1/3 size-64 rounded-full bg-orange-300/10 blur-3xl" />

      <div className="relative border-b border-[#dce7ef] px-5 py-5 sm:px-7">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-500/15 bg-orange-500/[0.06] px-3 py-1.5">
              <History className="size-3.5 text-orange-500" />
              <span className="text-[9px] font-black uppercase tracking-[0.18em] text-orange-700">Histórico oficial</span>
            </div>
            <h2 className="mt-3 text-2xl font-black tracking-[-0.035em] text-foreground">Histórico mensal das roletas</h2>
            <p className="mt-1 max-w-3xl text-xs text-slate-500">
              Presenças, voltas rápidas, visitas, atendimentos, ausências, ordem final e todas as mudanças de status registradas no período.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex h-10 items-center gap-2 rounded-xl border border-[#dbe6ee] bg-card px-3 shadow-sm">
              <CalendarRange className="size-4 text-orange-500" />
              <select aria-label="Mês" value={month} onChange={(event) => setMonth(Number(event.target.value))} className="bg-transparent text-xs font-bold text-zinc-900 outline-none">
                {MONTHS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
              </select>
              <select aria-label="Ano" value={year} onChange={(event) => setYear(Number(event.target.value))} className="bg-transparent text-xs font-bold text-zinc-900 outline-none">
                {years.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>
            <Button onClick={handleExport} disabled={!report.data || report.isLoading || exporting} className="h-10 rounded-xl bg-zinc-900 shadow-[0_12px_28px_-18px_rgba(4,29,61,.8)] hover:bg-zinc-900">
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
              Exportar PDF
            </Button>
          </div>
        </div>
      </div>

      <div className="relative space-y-6 p-5 sm:p-7">
        {report.isLoading ? (
          <div className="flex min-h-56 items-center justify-center rounded-[1.5rem] border border-white bg-white/70">
            <Loader2 className="size-6 animate-spin text-orange-500" />
          </div>
        ) : report.isError ? (
          <div className="rounded-[1.5rem] border border-rose-200 bg-rose-50/80 px-5 py-8 text-center">
            <p className="text-sm font-bold text-rose-800">Não foi possível carregar o histórico mensal.</p>
            <p className="mt-1 text-xs text-rose-600">Execute a migration da roleta diária e tente novamente.</p>
          </div>
        ) : report.data ? (
          <>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">Período selecionado</p>
                <p className="mt-1 text-lg font-black text-zinc-900">{monthLabel(month, year)}</p>
              </div>
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/15 bg-amber-50/70 px-3 py-1.5 text-[10px] font-bold text-amber-800">
                <Sparkles className="size-3.5" /> {report.data.days_count} roleta{report.data.days_count === 1 ? "" : "s"} registrada{report.data.days_count === 1 ? "" : "s"}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <Metric label="Roletas" value={report.data.days_count} tone="navy" />
              <Metric label="Presenças" value={totals.presence} tone="teal" />
              <Metric label="Visitas" value={totals.visits} tone="gold" />
              <Metric label="Atendimentos" value={totals.services} tone="navy" />
              <Metric label="Ausências" value={totals.absences} tone="rose" />
            </div>

            <div className="overflow-hidden rounded-[1.5rem] border border-[#dce7ef] bg-white/85 shadow-sm">
              <div className="flex items-center gap-2 border-b border-black/10 bg-[#050b16] px-5 py-3.5 text-white">
                <Waves className="size-4 text-orange-300" />
                <p className="text-[10px] font-black uppercase tracking-[0.16em]">Consolidado por corretor</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[840px] text-left">
                  <thead className="bg-[#f5f8fb] text-[9px] font-black uppercase tracking-[0.12em] text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Corretor</th>
                      <th className="px-3 py-3 text-center">Dias</th>
                      <th className="px-3 py-3 text-center">Presenças</th>
                      <th className="px-3 py-3 text-center">Visitas</th>
                      <th className="px-3 py-3 text-center">Atend.</th>
                      <th className="px-3 py-3 text-center">Ausências</th>
                      <th className="px-3 py-3 text-center">1ª posição</th>
                      <th className="px-3 py-3 text-center">Mudanças</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e8eef3]">
                    {report.data.summary.map((broker) => (
                      <tr key={broker.broker_id} className="transition hover:bg-orange-50/30">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <BrokerAvatar name={broker.broker_name} photoUrl={broker.photo_url} className="size-9 ring-2 ring-white shadow-sm" />
                            <span className="font-bold text-zinc-900">{broker.broker_name}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center font-bold text-slate-600">{broker.recorded_days}</td>
                        <td className="px-3 py-3 text-center font-black text-emerald-700">{broker.presence_days}</td>
                        <td className="px-3 py-3 text-center font-black text-orange-700">{broker.visits}</td>
                        <td className="px-3 py-3 text-center font-black text-amber-700">{broker.services}</td>
                        <td className="px-3 py-3 text-center font-black text-rose-700">{broker.absence_days}</td>
                        <td className="px-3 py-3 text-center font-bold text-zinc-900">{broker.first_positions}</td>
                        <td className="px-3 py-3 text-center text-slate-500">{broker.status_changes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <UserCheck className="size-4 text-orange-500" />
                <h3 className="text-sm font-black text-zinc-900">Detalhamento diário</h3>
              </div>
              {report.data.daily_history.length ? report.data.daily_history.map((day) => (
                <details key={day.date} className="group overflow-hidden rounded-[1.35rem] border border-[#dfe8ef] bg-white/80 open:shadow-sm">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3.5 hover:bg-orange-50/40">
                    <div>
                      <p className="text-xs font-black text-zinc-900">{new Date(`${day.date}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })}</p>
                      <p className="mt-0.5 text-[10px] text-slate-500">{day.brokers.length} corretor{day.brokers.length === 1 ? "" : "es"} registrado{day.brokers.length === 1 ? "" : "s"}</p>
                    </div>
                    <span className="rounded-full bg-zinc-900/[0.06] px-3 py-1 text-[9px] font-black uppercase tracking-[0.1em] text-zinc-900">Ver dia</span>
                  </summary>
                  <div className="border-t border-[#e5ecf1] bg-card px-4 py-2">
                    {day.brokers.map((broker) => (
                      <div key={broker.broker_id} className="flex flex-col gap-3 border-b border-[#edf1f4] py-3 last:border-0 lg:flex-row lg:items-center">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <div className="num flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-[11px] font-black text-white">
                            {broker.draw_order ? `${broker.draw_order}º` : "—"}
                          </div>
                          <BrokerAvatar name={broker.broker_name} photoUrl={broker.photo_url} className="size-9" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-black text-zinc-900">{broker.broker_name}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <StatusPill status={broker.initial_status} />
                              {broker.changes.map((change, index) => (
                                <span key={`${change.changed_at}-${index}`} className="flex items-center gap-1 text-[9px] text-slate-400">
                                  <span>→</span>
                                  <StatusPill status={change.status} />
                                  <span>{new Date(change.changed_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 lg:justify-end">
                          <span className="text-[9px] font-bold uppercase tracking-[0.08em] text-slate-400">Final</span>
                          <StatusPill status={broker.final_status} />
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              )) : (
                <div className="rounded-[1.35rem] border border-dashed border-[#d7e2ea] bg-white/65 px-6 py-12 text-center">
                  <UserRoundX className="mx-auto size-6 text-slate-400" />
                  <p className="mt-2 text-sm font-bold text-zinc-900">Nenhuma roleta registrada neste mês</p>
                  <p className="mt-1 text-xs text-slate-500">O histórico será preenchido automaticamente conforme as roletas forem geradas.</p>
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
