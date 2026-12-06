import { useMemo, useState } from "react";
import { CalendarClock, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SHIFTS, addDays, eachDate, shortRange, slotKey } from "@/lib/dutySchedule";
import { useWeekDuty } from "@/lib/dutyScheduleData";
import { renderScheduleCanvases, schedulePdfBlob, shortNames } from "@/lib/dutyScheduleRender";
import { todayBrasiliaISO } from "@/lib/format";
import { saveBlobAs } from "@/lib/saveFile";

/** Botão do cabeçalho do dashboard: baixa o PDF da escala da semana vigente (desativado enquanto não houver escala salva). */
export function WeekDutyDownloadButton({ className }: { className?: string }) {
  const week = useWeekDuty();
  const today = todayBrasiliaISO();
  // Linha sem data de início (dado incompleto) não derruba o painel: o cartão só aparece com escala válida.
  const schedule = week.data && typeof week.data.start_date === "string" && Array.isArray(week.data.locations) ? week.data : undefined;
  const names = useMemo(() => shortNames(schedule?.brokers ?? []), [schedule]);
  const [busy, setBusy] = useState(false);

  async function download() {
    if (!schedule || busy) return;
    setBusy(true);
    try {
      const weekIndex = Math.max(0, Math.floor(eachDate(schedule.start_date, schedule.days).indexOf(today) / 7));
      const list = await renderScheduleCanvases({ startDate: schedule.start_date, days: schedule.days, locations: schedule.locations, assignments: schedule.assignments, names, colors: schedule.colors, title: schedule.title });
      await saveBlobAs(await schedulePdfBlob(list[weekIndex] ? [list[weekIndex]!] : list), `escala-${addDays(schedule.start_date, weekIndex * 7)}.pdf`, "PDF");
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") toast.error("Não foi possível gerar o PDF da escala.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button type="button" className={className} disabled={!schedule || busy} title={schedule ? "Baixar a escala da semana em PDF" : "Ainda não há escala salva para esta semana"} onClick={() => void download()}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Baixar escala da semana
    </Button>
  );
}

/** Escala de plantão da semana vigente, para todos verem no dashboard. Só aparece se o gestor gerou e salvou uma escala para esta semana. */
export function WeekDutyCard({ brokerId }: { brokerId?: string | null }) {
  const week = useWeekDuty();
  const today = todayBrasiliaISO();
  const schedule = week.data && typeof week.data.start_date === "string" && Array.isArray(week.data.locations) ? week.data : undefined;
  const [busy, setBusy] = useState(false);
  const names = useMemo(() => shortNames(schedule?.brokers ?? []), [schedule]);
  const weekIndex = useMemo(() => (schedule ? Math.max(0, Math.floor(eachDate(schedule.start_date, schedule.days).indexOf(today) / 7)) : 0), [schedule, today]);

  const mine = useMemo(() => {
    if (!schedule || !brokerId) return [];
    const out: Array<{ date: string; place: string; shift: string }> = [];
    for (const date of eachDate(schedule.start_date, schedule.days)) {
      if (date < today) continue;
      for (const shift of SHIFTS) for (const location of schedule.locations) {
        if (schedule.assignments[slotKey(location.id, date, shift.key)] === brokerId) out.push({ date, place: location.name, shift: shift.label });
      }
    }
    return out.slice(0, 6);
  }, [schedule, brokerId, today]);

  if (week.isLoading || !schedule) return null;

  /** O PDF só é montado quando a pessoa pede: o dashboard não exibe a escala inteira, só oferece o arquivo. */
  async function download() {
    if (!schedule || busy) return;
    const current = schedule;
    setBusy(true);
    try {
      const list = await renderScheduleCanvases({ startDate: current.start_date, days: current.days, locations: current.locations, assignments: current.assignments, names, colors: current.colors, title: current.title });
      const canvases = list[weekIndex] ? [list[weekIndex]!] : list;
      const start = addDays(current.start_date, weekIndex * 7);
      await saveBlobAs(await schedulePdfBlob(canvases), `escala-${start}.pdf`, "PDF");
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") toast.error("Não foi possível gerar o PDF da escala.");
    } finally {
      setBusy(false);
    }
  }

  const weekStart = addDays(schedule.start_date, weekIndex * 7);
  const label = shortRange(weekStart, addDays(weekStart, 6));
  return (
    <section className="overflow-hidden rounded-[1.6rem] border border-black/[.085] bg-card shadow-[0_16px_45px_-35px_rgba(4,29,61,.55)]" aria-label="Escala de plantão da semana">
      <header className="relative flex flex-wrap items-center gap-3 bg-[#050b16] px-5 py-4 text-white">
        <div className="pointer-events-none absolute -right-12 -top-16 size-40 rounded-full bg-orange-500/25 blur-3xl" />
        <span className="relative grid size-10 place-items-center rounded-xl bg-orange-500 text-foreground"><CalendarClock className="size-5" /></span>
        <div className="relative min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-[.2em] text-orange-300">Escala de plantão · semana vigente</p>
          <h2 className="truncate font-display text-lg font-black tracking-tight">{schedule.title || "Escala de plantões"} {(schedule.title ?? "").includes(label) ? null : <span className="font-semibold text-white/55">· {label}</span>}</h2>
        </div>
        <Button type="button" size="sm" className="relative rounded-xl bg-orange-500 font-bold text-foreground hover:bg-orange-400" disabled={busy} onClick={() => void download()}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Baixar escala (PDF)</Button>
      </header>
      {mine.length ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-black/[.06] bg-orange-50/60 px-5 py-3 text-xs">
          <strong className="text-[10px] font-black uppercase tracking-[.16em] text-orange-700">Seus plantões</strong>
          {mine.map((item) => <span key={`${item.date}${item.place}${item.shift}`} className="rounded-full border border-orange-200 bg-card px-2.5 py-1 font-semibold">{item.date.split("-").reverse().slice(0, 2).join("/")} · {item.place} · {item.shift}</span>)}
        </div>
      ) : null}
    </section>
  );
}
