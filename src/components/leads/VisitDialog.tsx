import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormField, FormFooter, FormSection, SubmitButton, formShellClass } from "@/components/ui/form-layout";
import { Input } from "@/components/ui/input";
import { stagePatch, useUpdateLead } from "@/lib/leads";
import type { Lead } from "@/lib/leadsCore";
import { visitIso, visitLabel, visitParts } from "@/lib/leadVisit";

/** Pop-up ao levar um lead para "Visita" (ou remarcar): data e horário são obrigatórios; cancelar não move o lead. */
export function VisitDialog({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const update = useUpdateLead();

  useEffect(() => {
    const current = lead?.stage === "visit" && lead.visit_at ? visitParts(lead.visit_at) : null;
    setDate(current?.date ?? "");
    setTime(current?.time ?? "");
  }, [lead?.id]);

  const visitAt = visitIso(date, time);

  function submit() {
    if (!lead || update.isPending) return;
    if (!visitAt) return void toast.error("Informe a data e o horário da visita.");
    const moving = lead.stage !== "visit";
    const next = moving ? stagePatch(lead, "visit") : { patch: {}, log: { kind: "note", body: "" } };
    const when = `Visita marcada para ${visitLabel(visitAt)}.`;
    update.mutate({ id: lead.id, patch: { ...next.patch, visit_at: visitAt }, log: { kind: next.log.kind, body: next.log.body ? `${next.log.body} ${when}` : when } }, {
      onSuccess: () => { toast.success(when); onClose(); },
      onError: () => toast.error("Não foi possível salvar a visita. Tente de novo."),
    });
  }

  return (
    <Dialog open={Boolean(lead)} onOpenChange={(open) => { if (!open && !update.isPending) onClose(); }}>
      <FormDialogContent size="sm">
        <FormDialogHeader title="Agendar visita" description={<>{lead?.name}. Você será lembrado no dia da visita.</>} />
        <form className={formShellClass} noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <FormBody>
            <FormSection title="Quando">
              <FormField label="Data da visita" htmlFor="visit-date" required>
                <DateInput id="visit-date" value={date} onValueChange={setDate} />
              </FormField>
              <FormField label="Horário" htmlFor="visit-time" required>
                <Input id="visit-time" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
              </FormField>
            </FormSection>
          </FormBody>
          <FormFooter>
            <CancelButton disabled={update.isPending} onClick={onClose} />
            <SubmitButton pending={update.isPending} pendingLabel="Salvando..." disabled={!visitAt}><CalendarClock className="size-4" /> Salvar visita</SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}
