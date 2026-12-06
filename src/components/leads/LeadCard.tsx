import { ArrowRightLeft, CalendarClock, Check, Copy, Flame, MessageCircle, Snowflake, Sun, Users } from "lucide-react";
import { useState, type DragEvent } from "react";
import { toast } from "sonner";
import { brl } from "@/lib/format";
import { STAGES, TEMPERATURES, formatPhone, idleDays, isInactive, isOverdue, isUnattended, leadTemperature, nextTemperature, normalizePhone, sourceLabel, timeAgo, whatsappLink, type Lead, type LeadStage, type LeadTemperature } from "@/lib/leadsCore";
import { visitLabel } from "@/lib/leadVisit";
import { cn } from "@/lib/utils";

export async function copyPhone(phone: string | null) {
  const digits = normalizePhone(phone);
  if (!digits) { toast.error("Este lead não tem telefone."); return false; }
  try {
    await navigator.clipboard.writeText(digits);
    toast.success(`Telefone copiado: ${formatPhone(digits)}`);
    return true;
  } catch {
    toast.error("Não consegui copiar. Selecione o número e copie manualmente.");
    return false;
  }
}

const dayLabel = (iso: string) => iso.slice(0, 10).split("-").reverse().slice(0, 2).join("/");

const TEMP_STYLE: Record<LeadTemperature, { box: string; icon: typeof Flame }> = {
  alta: { box: "bg-rose-50 text-rose-600 ring-rose-200 hover:bg-rose-100", icon: Flame },
  media: { box: "bg-amber-50 text-amber-700 ring-amber-200 hover:bg-amber-100", icon: Sun },
  baixa: { box: "bg-sky-50 text-sky-700 ring-sky-200 hover:bg-sky-100", icon: Snowflake },
};

/** Cartão do kanban: nome, telefone, indicador frio/morno/quente, WhatsApp e cópia do telefone sempre à vista. */
export function LeadCard({ lead, ownerName, partnerNames, onOpen, onMove, onTemperature, onDragId, draggable = true, selectMode = false, selected = false, onToggle }: {
  lead: Lead; ownerName: string | null; partnerNames?: string[]; onOpen: () => void; onMove?: (lead: Lead, stage: LeadStage) => void; onTemperature?: (lead: Lead, value: LeadTemperature) => void;
  onDragId?: (id: string | null) => void; draggable?: boolean; selectMode?: boolean; selected?: boolean; onToggle?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const unattended = isUnattended(lead);
  const overdue = isOverdue(lead);
  const inactive = !unattended && isInactive(lead);
  const whatsapp = whatsappLink(lead.phone);
  const analysis = lead.whatsapp_analysis;
  const temperature = leadTemperature(lead);
  const tempStyle = TEMP_STYLE[temperature.value];
  const TempIcon = tempStyle.icon;
  const tempLabel = TEMPERATURES.find((item) => item.key === temperature.value)!.label;

  function onDragStart(event: DragEvent<HTMLElement>) {
    event.dataTransfer.setData("text/plain", lead.id);
    event.dataTransfer.setData("text/lead-id", lead.id);
    event.dataTransfer.effectAllowed = "move";
    onDragId?.(lead.id);
  }

  const activate = () => (selectMode && onToggle ? onToggle() : onOpen());

  return (
    <article
      draggable={draggable && !selectMode}
      onDragStart={onDragStart}
      onDragEnd={() => onDragId?.(null)}
      onClick={activate}
      onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); activate(); } }}
      role="button"
      tabIndex={0}
      aria-pressed={selectMode ? selected : undefined}
      aria-label={`Lead ${lead.name}, ${tempLabel}${unattended ? ", novo e sem atendimento" : ""}${overdue ? ", retorno atrasado" : ""}${inactive ? ", sem atividade" : ""}`}
      className={cn(
        "group relative cursor-grab rounded-2xl border bg-card p-3.5 text-left shadow-[0_1px_2px_rgba(0,0,0,.03)] transition hover:-translate-y-px hover:shadow-[0_10px_28px_-16px_rgba(0,0,0,.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 active:cursor-grabbing",
        unattended && "lead-alert",
        selected && "border-orange-500 bg-orange-50/50 ring-2 ring-orange-400",
        (overdue || inactive) && !unattended && "border-amber-300",
      )}
    >
      {selectMode ? (
        <span aria-hidden className={cn("absolute right-3 top-3 grid size-5 place-items-center rounded-md border", selected ? "border-orange-500 bg-orange-500 text-white" : "bg-card")}>{selected ? <Check className="size-3.5" /> : null}</span>
      ) : null}

      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 truncate text-[13px] font-bold text-zinc-900">{lead.name}</p>
        {!selectMode ? (
          <button
            type="button"
            title={`${tempLabel}${temperature.estimated ? " (estimado). Clique para mudar" : ". Clique para mudar"}`}
            aria-label={`Temperatura: ${tempLabel}. Clique para mudar`}
            onClick={(event) => { event.stopPropagation(); onTemperature?.(lead, nextTemperature(temperature.value)); }}
            className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-black uppercase tracking-wide ring-1 transition", tempStyle.box, temperature.estimated && "opacity-80")}
          >
            <TempIcon className="size-3" />{tempLabel}
          </button>
        ) : null}
      </div>
      <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">{lead.phone ? formatPhone(lead.phone) : lead.email ?? "Sem contato"}</p>

      {lead.property_code || lead.property_title ? (
        <p className="mt-2 line-clamp-2 text-[11.5px] leading-snug text-zinc-600">
          {lead.property_code ? <span className="font-semibold text-zinc-800">{lead.property_code}</span> : null}
          {lead.property_code && lead.property_title ? " · " : null}
          {lead.property_title}
        </p>
      ) : lead.message ? (
        <p className="mt-2 line-clamp-2 text-[11.5px] italic leading-snug text-zinc-500">“{lead.message}”</p>
      ) : null}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-600">{sourceLabel(lead.source)}</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{lead.transaction === "aluguel" ? "Locação" : "Venda"}</span>
        {lead.proposal_status && (lead.stage === "proposal" || lead.stage === "won") ? (
          <span className={cn("rounded-full px-2 py-0.5 uppercase", lead.proposal_status === "aceita" ? "bg-emerald-100 text-emerald-700" : lead.proposal_status === "caida" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800")}>
            {({ formalizada: "Formalizada", aceita: "Aceita", contraproposta: "Contraproposta", caida: "Caiu" } as const)[lead.proposal_status]}
          </span>
        ) : null}
        {lead.property_price ? <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-700">{brl(lead.property_price)}</span> : null}
        {analysis ? <span title="Probabilidade de avançar, segundo a análise da conversa" className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">{analysis.buy_probability}% chance</span> : null}
        {lead.is_fifty ? <span title={partnerNames?.length ? `Fifty com ${partnerNames.join(", ")}` : "Lead Fifty"} className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-violet-700"><Users className="size-3" />Fifty{partnerNames?.length ? ` · ${partnerNames.map((name) => name.split(" ")[0]).join(", ")}` : ""}</span> : null}
        {unattended ? <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-600">Sem atendimento</span> : null}
        {lead.stage === "visit" && lead.visit_at ? <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-violet-800"><CalendarClock className="size-3" />Visita {visitLabel(lead.visit_at)}</span> : null}
        {overdue ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-amber-700"><CalendarClock className="size-3" />Retorno atrasado</span> : lead.next_action_at && lead.stage !== "won" ? <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-sky-700"><CalendarClock className="size-3" />Retorno {dayLabel(lead.next_action_at)}</span> : null}
        {inactive ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">Sem atividade há {idleDays(lead)} dias</span> : null}
      </div>

      <p className="mt-2.5 truncate text-[10.5px] text-zinc-400">{timeAgo(lead.created_at)}{ownerName ? ` · ${ownerName.split(" ")[0]}` : " · sem dono"}</p>

      {!selectMode ? (
        <div className="mt-2.5 flex items-center gap-1.5" onClick={(event) => event.stopPropagation()}>
          {whatsapp ? (
            <a href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`Abrir WhatsApp de ${lead.name}`} className="inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-2 text-[11px] font-bold text-white transition hover:bg-emerald-600">
              <MessageCircle className="size-3.5" /> WhatsApp
            </a>
          ) : (
            <span className="inline-flex h-8 flex-1 items-center justify-center rounded-xl bg-zinc-100 px-2 text-[11px] font-semibold text-zinc-400">Sem WhatsApp</span>
          )}
          <button
            type="button"
            aria-label={`Copiar telefone de ${lead.name}`}
            title="Copiar telefone"
            className="grid size-8 shrink-0 place-items-center rounded-xl border bg-card text-zinc-600 hover:border-orange-300 hover:text-orange-700"
            onClick={async () => { if (await copyPhone(lead.phone)) { setCopied(true); window.setTimeout(() => setCopied(false), 1600); } }}
          >
            {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
          </button>
          {onMove ? (
            <label className="relative grid size-8 shrink-0 cursor-pointer place-items-center rounded-xl border bg-card text-zinc-600 hover:border-orange-300 hover:text-orange-700 focus-within:ring-2 focus-within:ring-orange-400" title="Mover para outra etapa">
              <ArrowRightLeft className="size-3.5" aria-hidden />
              <select
                aria-label={`Mover ${lead.name} para outra etapa`}
                value=""
                onChange={(event) => { if (event.target.value) onMove(lead, event.target.value as LeadStage); }}
                className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
              >
                <option value="">Mover para…</option>
                {STAGES.filter((stage) => stage.key !== lead.stage).map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
