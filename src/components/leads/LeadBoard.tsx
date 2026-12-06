import { useRef, useState, type DragEvent } from "react";
import { LeadCard } from "@/components/leads/LeadCard";
import { brlCompact } from "@/lib/format";
import { STAGES, type Lead, type LeadStage, type LeadTemperature } from "@/lib/leadsCore";
import { cn } from "@/lib/utils";

/**
 * Quadro kanban: uma coluna por etapa. O cartão se arrasta com o mouse (clicar, segurar e soltar em outra coluna);
 * o seletor "Mover" do cartão faz o mesmo no celular. Só mostra o quadro: quem decide o que fazer é a página.
 */
export function LeadBoard({ leads, brokerNames, selectMode, picked, onToggle, onPickMany, onOpen, onMove, onTemperature }: {
  leads: Lead[];
  brokerNames: Map<string, string>;
  selectMode: boolean;
  picked: Set<string>;
  onToggle: (id: string) => void;
  onPickMany: (ids: string[], select: boolean) => void;
  onOpen: (id: string) => void;
  onMove: (id: string, stage: LeadStage) => void;
  onTemperature: (lead: Lead, value: LeadTemperature) => void;
}) {
  const [dropStage, setDropStage] = useState<LeadStage | null>(null);
  const dragged = useRef<string | null>(null);

  const byStage = new Map<LeadStage, Lead[]>(STAGES.map((stage) => [stage.key, []]));
  for (const lead of leads) byStage.get(lead.stage)?.push(lead);

  function drop(event: DragEvent, stage: LeadStage) {
    event.preventDefault();
    setDropStage(null);
    const id = dragged.current || event.dataTransfer.getData("text/plain") || event.dataTransfer.getData("text/lead-id");
    dragged.current = null;
    if (id) onMove(id, stage);
  }

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
      <div className="flex min-w-max snap-x gap-4 sm:grid sm:min-w-0 sm:grid-cols-3 xl:grid-cols-5">
        {STAGES.map((stage) => {
          const items = byStage.get(stage.key) ?? [];
          const total = items.reduce((sum, lead) => sum + (lead.property_price ?? 0), 0);
          const everyPicked = items.length > 0 && items.every((lead) => picked.has(lead.id));
          return (
            <section
              key={stage.key}
              aria-label={`Etapa ${stage.label}`}
              data-stage={stage.key}
              onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }}
              onDragEnter={(event) => { event.preventDefault(); setDropStage(stage.key); }}
              onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropStage((current) => (current === stage.key ? null : current)); }}
              onDrop={(event) => drop(event, stage.key)}
              className={cn("flex w-[290px] shrink-0 snap-start flex-col rounded-3xl border bg-[#faf9f7] p-3 transition sm:w-auto", dropStage === stage.key && "border-orange-400 bg-orange-50/60")}
            >
              <header className="mb-3 px-1.5">
                <div className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: stage.dot }} />
                  <h2 className="text-xs font-black uppercase tracking-[0.12em]">{stage.label}</h2>
                  <span className="ml-auto rounded-full bg-card px-2 py-0.5 text-[11px] font-bold text-zinc-500 ring-1 ring-zinc-200">{items.length}</span>
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-[10px] text-zinc-400">{total ? brlCompact(total) : "—"}</span>
                  {selectMode && items.length ? (
                    <button type="button" className="text-[10px] font-bold text-orange-700 hover:underline" onClick={() => onPickMany(items.map((lead) => lead.id), !everyPicked)}>
                      {everyPicked ? "Desmarcar todos" : "Marcar todos"}
                    </button>
                  ) : null}
                </div>
              </header>
              <div className="flex min-h-24 flex-1 flex-col gap-2.5">
                {items.map((lead) => (
                  <LeadCard
                    key={lead.id}
                    lead={lead}
                    ownerName={brokerNames.get(lead.owner_broker_id ?? "") ?? null}
                    partnerNames={lead.is_fifty ? lead.fifty_broker_ids.map((id) => brokerNames.get(id)).filter((name): name is string => Boolean(name)) : undefined}
                    selectMode={selectMode}
                    selected={picked.has(lead.id)}
                    onToggle={() => onToggle(lead.id)}
                    onOpen={() => onOpen(lead.id)}
                    onMove={(item, target) => onMove(item.id, target)}
                    onTemperature={onTemperature}
                    onDragId={(id) => { dragged.current = id; if (!id) setDropStage(null); }}
                  />
                ))}
                {!items.length ? <p className="grid flex-1 place-items-center rounded-2xl border border-dashed px-3 py-6 text-center text-[11px] text-zinc-400">{stage.hint}</p> : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
