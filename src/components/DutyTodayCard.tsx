import { useEffect, useId, useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, Loader2, MinusCircle, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { dutyErrorMessage, todayDuties, useDutyReport, useDutyReportActions, type DutyEntry, type DutyEntryInput, type TodayDuty } from "@/lib/dutyReports";
import { useWeekDuty } from "@/lib/dutyScheduleData";
import { todayBrasiliaISO } from "@/lib/format";
import { cn } from "@/lib/utils";

const timeOf = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const nowTime = () => timeOf(new Date().toISOString());
/** Horário "HH:mm" do dia do plantão em São Paulo (UTC-3, sem horário de verão desde 2019). */
const isoAt = (date: string, time: string) => `${date}T${/^\d{2}:\d{2}$/.test(time) ? time : "12:00"}:00-03:00`;

type Draft = { time: string; client_label: string; interest: string; notes: string };
const emptyDraft = (): Draft => ({ time: nowTime(), client_label: "", interest: "", notes: "" });

function EntryForm({ initial, submitLabel, busy, onSubmit, onCancel }: { initial: Draft; submitLabel: string; busy: boolean; onSubmit: (draft: Draft) => void; onCancel?: () => void }) {
  const [draft, setDraft] = useState(initial);
  const uid = useId();
  const set = (key: keyof Draft) => (event: { target: { value: string } }) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  return (
    <form
      className="space-y-3 rounded-2xl border bg-muted/30 p-3"
      onSubmit={(event) => { event.preventDefault(); onSubmit(draft); setDraft(emptyDraft()); }}
    >
      <div className="grid gap-3 sm:grid-cols-[7rem_1fr_1fr]">
        <div className="space-y-1">
          <Label htmlFor={`${uid}-time`} className="text-xs">Horário</Label>
          <Input id={`${uid}-time`} type="time" required value={draft.time} onChange={set("time")} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-client`} className="text-xs">Cliente (nome ou apelido)</Label>
          <Input id={`${uid}-client`} maxLength={80} value={draft.client_label} onChange={set("client_label")} placeholder="Opcional" autoComplete="off" />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-interest`} className="text-xs">Interesse</Label>
          <Input id={`${uid}-interest`} maxLength={80} value={draft.interest} onChange={set("interest")} placeholder="Ex.: 2 quartos, compra" autoComplete="off" />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${uid}-notes`} className="text-xs">Observação</Label>
        <Textarea id={`${uid}-notes`} maxLength={500} rows={2} value={draft.notes} onChange={set("notes")} placeholder="Opcional. Não registre CPF, telefone nem outros dados sensíveis." />
      </div>
      <div className="flex justify-end gap-2">
        {onCancel ? <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancelar</Button> : null}
        <Button type="submit" size="sm" disabled={busy} className="rounded-xl bg-black text-white hover:bg-zinc-800">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} {submitLabel}
        </Button>
      </div>
    </form>
  );
}

function EntryRow({ entry, date, onSave, onRemove, busy }: { entry: DutyEntry; date: string; onSave: (input: DutyEntryInput & { id: string }) => void; onRemove: (id: string) => void; busy: boolean }) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (editing) {
    return (
      <li>
        <EntryForm
          initial={{ time: timeOf(entry.attended_at), client_label: entry.client_label ?? "", interest: entry.interest ?? "", notes: entry.notes ?? "" }}
          submitLabel="Salvar" busy={busy} onCancel={() => setEditing(false)}
          onSubmit={(draft) => { onSave({ id: entry.id, client_label: draft.client_label, interest: draft.interest, notes: draft.notes, attended_at: isoAt(date, draft.time) }); setEditing(false); }}
        />
      </li>
    );
  }
  return (
    <li className="flex items-start gap-3 rounded-2xl border bg-background px-3 py-2.5 text-sm">
      <span className="num mt-0.5 rounded-lg bg-black px-2 py-0.5 text-xs font-bold text-white">{timeOf(entry.attended_at)}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{entry.client_label || "Cliente sem identificação"}{entry.interest ? <span className="font-normal text-muted-foreground"> · {entry.interest}</span> : null}</p>
        {entry.notes ? <p className="text-xs text-muted-foreground">{entry.notes}</p> : null}
      </div>
      <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Editar atendimento" onClick={() => setEditing(true)}><Pencil className="size-4" /></Button>
      {confirm ? (
        <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => onRemove(entry.id)}>Confirmar exclusão</Button>
      ) : (
        <Button type="button" variant="ghost" size="icon" className="size-8 text-rose-600" aria-label="Excluir atendimento" onClick={() => { setConfirm(true); window.setTimeout(() => setConfirm(false), 4000); }}><Trash2 className="size-4" /></Button>
      )}
    </li>
  );
}

function DutyDialog({ duty, brokerId, userId, open, onOpenChange }: { duty: TodayDuty; brokerId: string; userId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const report = useDutyReport(duty, brokerId);
  const { saveReport, addEntry, updateEntry, removeEntry } = useDutyReportActions(duty, brokerId, userId);
  const data = report.data ?? null;
  const [notes, setNotes] = useState("");
  useEffect(() => { setNotes(data?.notes ?? ""); }, [data?.id, data?.notes]);
  const busy = saveReport.isPending || addEntry.isPending || updateEntry.isPending || removeEntry.isPending;
  const fail = (error: unknown) => toast.error(dutyErrorMessage(error));

  function choose(hadService: boolean) {
    saveReport.mutate({ hadService, notes }, { onError: fail, onSuccess: () => toast.success(hadService ? "Marcado: houve atendimento. Adicione os atendimentos abaixo." : "Marcado: sem atendimento neste plantão.") });
  }

  async function add(draft: Draft) {
    try {
      const reportId = data?.id ?? (await saveReport.mutateAsync({ hadService: true, notes }));
      await addEntry.mutateAsync({ reportId, client_label: draft.client_label, interest: draft.interest, notes: draft.notes, attended_at: isoAt(duty.date, draft.time) });
      toast.success("Atendimento lançado.");
    } catch (error) { fail(error); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Plantão de hoje · {duty.place}</DialogTitle>
          <DialogDescription>{duty.shiftLabel}{duty.time ? ` · ${duty.time}` : ""}. Informe se houve atendimento e lance cada um deles. Você pode editar até o fim do dia.</DialogDescription>
        </DialogHeader>
        {report.isLoading ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Carregando…</p>
        ) : report.isError ? (
          <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Não foi possível carregar o relatório deste plantão.</p>
        ) : (
          <div className="space-y-4">
            <div role="group" aria-label="Houve atendimento?" className="grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={data?.had_service === true} disabled={busy} onClick={() => choose(true)}
                className={cn("flex items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold transition", data?.had_service === true ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "hover:border-orange-300")}>
                <CheckCircle2 className="size-4" /> Houve atendimento
              </button>
              <button type="button" aria-pressed={data?.had_service === false} disabled={busy} onClick={() => choose(false)}
                className={cn("flex items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold transition", data?.had_service === false ? "border-zinc-700 bg-zinc-100 text-zinc-900" : "hover:border-orange-300")}>
                <MinusCircle className="size-4" /> Sem atendimento
              </button>
            </div>

            {data ? (
              <div className="space-y-1.5">
                <Label htmlFor="duty-report-notes" className="text-xs">Observação do plantão</Label>
                <Textarea id="duty-report-notes" rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Opcional" />
                <div className="flex justify-end">
                  <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={busy || notes.trim() === (data.notes ?? "")} onClick={() => saveReport.mutate({ hadService: data.had_service, notes }, { onError: fail, onSuccess: () => toast.success("Observação salva.") })}>Salvar observação</Button>
                </div>
              </div>
            ) : null}

            {data?.had_service ? (
              <section className="space-y-3" aria-label="Atendimentos do plantão">
                <h3 className="flex items-center justify-between text-sm font-bold">Atendimentos lançados <span className="num rounded-full bg-black px-2.5 py-0.5 text-xs text-white">{data.entries.length}</span></h3>
                {data.entries.length ? (
                  <ul className="space-y-2">
                    {data.entries.map((entry) => (
                      <EntryRow key={entry.id} entry={entry} date={duty.date} busy={busy}
                        onSave={(input) => updateEntry.mutate(input, { onError: fail, onSuccess: () => toast.success("Atendimento atualizado.") })}
                        onRemove={(id) => removeEntry.mutate(id, { onError: fail, onSuccess: () => toast.success("Atendimento excluído.") })} />
                    ))}
                  </ul>
                ) : <p className="rounded-2xl border border-dashed py-5 text-center text-sm text-muted-foreground">Nenhum atendimento detalhado ainda.</p>}
                <EntryForm key={data.entries.length} initial={emptyDraft()} submitLabel="Adicionar atendimento" busy={busy} onSubmit={(draft) => void add(draft)} />
              </section>
            ) : null}
            {!data ? <p className="text-center text-xs text-muted-foreground">Escolha uma opção para registrar o plantão.</p> : null}
          </div>
        )}
        <div className="flex justify-end"><Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}><X className="size-4" /> Fechar</Button></div>
      </DialogContent>
    </Dialog>
  );
}

function DutyCard({ duty, brokerId, userId }: { duty: TodayDuty; brokerId: string; userId: string }) {
  const [open, setOpen] = useState(false);
  const report = useDutyReport(duty, brokerId);
  const data = report.data ?? null;
  const status = report.isError ? { text: "Não foi possível carregar", className: "bg-rose-500 text-white" } : !data ? { text: "Lançar atendimentos", className: "bg-orange-500 text-foreground" } : data.had_service ? { text: `${data.entries.length} atendimento(s) lançado(s)`, className: "bg-emerald-500 text-white" } : { text: "Sem atendimento", className: "bg-white/15 text-white" };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group relative flex w-full items-center gap-4 overflow-hidden rounded-[1.6rem] border border-black/[.085] bg-[#050b16] px-5 py-4 text-left text-white shadow-[0_16px_45px_-35px_rgba(4,29,61,.55)] transition hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
        aria-label={`Plantão de hoje em ${duty.place}, turno da ${duty.shiftLabel.toLowerCase()}. Abrir para lançar atendimentos`}
      >
        <span className="pointer-events-none absolute -right-12 -top-16 size-40 rounded-full bg-orange-500/25 blur-3xl" />
        <span className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-orange-500 text-foreground"><CalendarClock className="size-5" /></span>
        <span className="relative min-w-0 flex-1">
          <span className="block text-[10px] font-black uppercase tracking-[.2em] text-orange-300">Plantão de hoje</span>
          <span className="block truncate font-display text-lg font-black tracking-tight">{duty.place}</span>
          <span className="block text-sm font-semibold text-white/70">{duty.shiftLabel}</span>
        </span>
        <span className={cn("relative rounded-full px-3 py-1.5 text-[11px] font-black", status.className)}>{report.isLoading ? "…" : status.text}</span>
      </button>
      {open ? <DutyDialog duty={duty} brokerId={brokerId} userId={userId} open={open} onOpenChange={setOpen} /> : null}
    </>
  );
}

/** Card do dashboard do corretor: aparece só quando ele está escalado no dia. Mostra o local e o turno e abre o lançamento de atendimentos. */
export function DutyTodayCard({ brokerId, userId }: { brokerId: string | null | undefined; userId: string | null | undefined }) {
  const week = useWeekDuty();
  const today = todayBrasiliaISO();
  const duties = useMemo(() => todayDuties(week.data, brokerId, today), [week.data, brokerId, today]);
  if (week.isError && brokerId) {
    return <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Não foi possível verificar o seu plantão de hoje. Atualize a página para tentar de novo.</p>;
  }
  if (!brokerId || !userId || !duties.length) return null;
  return (
    <section className="grid gap-3" aria-label="Plantão de hoje">
      {duties.map((duty) => <DutyCard key={`${duty.locationId}${duty.shift}`} duty={duty} brokerId={brokerId} userId={userId} />)}
    </section>
  );
}
