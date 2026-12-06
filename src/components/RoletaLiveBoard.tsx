import { useEffect, useMemo, useState } from "react";
import { Loader2, Maximize2, Minimize2, Sparkles } from "lucide-react";
import { CONTRACT_LOGO_LIGHT_DATA_URI } from "@/assets/contractLogoLightData";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { LiveClock, useFullscreen, useIdleCursor } from "@/components/LiveScreenKit";
import { liveGridLayout } from "@/lib/liveRouletteLayout";
import { cn } from "@/lib/utils";

export type LiveStatus = "present" | "back_soon" | "visit" | "service" | "absent";

export type LiveRow = {
  entry_id: string;
  attendance_date: string;
  broker_name: string;
  photo_url: string | null;
  draw_order: number | null;
  status: LiveStatus;
  drawn_at: string | null;
  updated_at: string;
};

/** Cada status é uma pílula suave: fundo clarinho, texto na cor do status e a bolinha. O laranja é só do "próximo". */
const STATUS: Record<LiveStatus, { label: string; chip: string; dot: string }> = {
  present: { label: "Presente", chip: "bg-emerald-50 text-emerald-700 ring-emerald-200/70", dot: "bg-emerald-500" },
  back_soon: { label: "Volta já", chip: "bg-violet-50 text-violet-700 ring-violet-200/70", dot: "bg-violet-500" },
  visit: { label: "Em visita", chip: "bg-sky-50 text-sky-700 ring-sky-200/70", dot: "bg-sky-500" },
  service: { label: "Atendimento", chip: "bg-amber-50 text-amber-700 ring-amber-200/70", dot: "bg-amber-500" },
  absent: { label: "Ausente", chip: "bg-rose-50 text-rose-700 ring-rose-200/70", dot: "bg-rose-500" },
};

function formatTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

const ordinal = (value: number) => `${value}º`;

/** Mede a área da lista sempre que ela muda de tamanho (inclusive na primeira montagem e ao trocar a janela). */
function useElementBox() {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      setBox((current) => (current.width === rect.width && current.height === rect.height ? current : { width: rect.width, height: rect.height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [element]);
  return [setElement, box] as const;
}

/** Quadro da Roleta Live para TV: ordem do dia, próximo atendimento e status, de 1 a 40+ corretores, sem rolagem. */
export function RoletaLiveBoard({ rows, loading = false, error = false }: { rows: LiveRow[]; loading?: boolean; error?: boolean }) {
  const { active: fullscreen, toggle: toggleFullscreen, supported } = useFullscreen();
  const idle = useIdleCursor(2800);
  const [gridRef, box] = useElementBox();

  const activeRows = useMemo(
    () => rows.filter((row) => row.status !== "absent").sort((a, b) => (a.draw_order ?? Number.MAX_SAFE_INTEGER) - (b.draw_order ?? Number.MAX_SAFE_INTEGER)),
    [rows],
  );
  const availableRows = useMemo(() => activeRows.filter((row) => row.status === "present"), [activeRows]);
  const absentRows = useMemo(() => rows.filter((row) => row.status === "absent").sort((a, b) => a.broker_name.localeCompare(b.broker_name, "pt-BR")), [rows]);
  const nextRow = availableRows[0] ?? null;
  const position = (row: LiveRow) => row.draw_order ?? activeRows.indexOf(row) + 1;

  const counts = {
    present: availableRows.length,
    back_soon: rows.filter((row) => row.status === "back_soon").length,
    visit: rows.filter((row) => row.status === "visit").length,
    service: rows.filter((row) => row.status === "service").length,
    absent: absentRows.length,
  } satisfies Record<LiveStatus, number>;
  const updatedAt = rows.reduce<string | null>((latest, row) => (!latest || new Date(row.updated_at) > new Date(latest) ? row.updated_at : latest), null);
  const drawnAt = rows.find((row) => row.drawn_at)?.drawn_at ?? null;

  const layout = liveGridLayout(activeRows.length, box.width, box.height);
  const gap = layout.gap;
  // Uma coluna só (poucos corretores): a lista não estica pela tela inteira.
  const listMaxWidth = layout.columns === 1 ? 1100 : undefined;
  const cardWidth = Math.min(listMaxWidth ?? Infinity, (box.width - gap * 3 * (layout.columns - 1)) / layout.columns);
  const font = Math.max(12, Math.min(30, layout.cardHeight * 0.28, cardWidth * 0.048));
  // Cartão baixo demais para duas linhas: o status vira só a bolinha colorida à direita.
  const compact = layout.cardHeight < 50;

  return (
    <main className={cn("relative flex h-[calc(100dvh-44px)] w-full flex-col overflow-hidden bg-[#f4f2ee] font-sans text-neutral-900 antialiased", idle && fullscreen && "cursor-none")}>
      <header className="relative z-10 flex shrink-0 flex-wrap items-center gap-x-[clamp(1rem,2.6vw,3rem)] gap-y-3 bg-[#09090a] px-[clamp(1.2rem,3.2vw,4rem)] pb-[clamp(0.9rem,2.2vh,1.5rem)] pt-[clamp(0.9rem,2.4vh,1.8rem)] text-white">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_140%_at_85%_-20%,rgba(244,122,32,0.22),transparent_60%),radial-gradient(40%_120%_at_10%_120%,rgba(255,255,255,0.05),transparent_60%)]" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#F47A20]/70 to-transparent" />
        <div className="flex items-center gap-[clamp(0.8rem,1.6vw,1.6rem)]">
          <img src={CONTRACT_LOGO_LIGHT_DATA_URI} alt="ELEVE Gestão Imobiliária" className="h-[clamp(1.5rem,3.6vh,2.4rem)] w-auto shrink-0 object-contain opacity-95" />
          <span aria-hidden="true" className="hidden h-[clamp(1.4rem,3.4vh,2.2rem)] w-px bg-white/12 md:block" />
          <div className="hidden min-w-0 md:block">
            <p className="flex items-center gap-2 text-[clamp(0.5rem,1vh,0.64rem)] font-medium uppercase tracking-[0.32em] text-white/60">
              <span className="relative flex size-1.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400/60" /><span className="relative inline-flex size-1.5 rounded-full bg-emerald-400" /></span>
              Ao vivo
            </p>
            <h1 className="mt-1 truncate text-[clamp(0.95rem,2.3vh,1.5rem)] font-light leading-none tracking-[-0.02em] text-white/90">Roleta de atendimento</h1>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-[clamp(0.8rem,1.6vw,1.6rem)] md:order-last">
          <LiveClock tone="dark" />
          {supported ? (
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? "Sair da tela cheia" : "Abrir em tela cheia"}
              title={fullscreen ? "Sair da tela cheia" : "Tela cheia"}
              className={cn("flex size-9 items-center justify-center rounded-full text-white/60 transition hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F47A20]", idle && fullscreen && "opacity-0")}
            >
              {fullscreen ? <Minimize2 className="size-[1.1rem]" /> : <Maximize2 className="size-[1.1rem]" />}
            </button>
          ) : null}
        </div>

        {nextRow ? (
          <div className="order-last flex w-full min-w-0 items-center gap-[clamp(0.8rem,1.5vw,1.5rem)] md:order-none md:mx-auto md:w-auto">
            <BrokerAvatar name={nextRow.broker_name} photoUrl={nextRow.photo_url} className="size-[clamp(2.6rem,6.6vh,3.8rem)] shrink-0 bg-[#1b1b1d] text-[clamp(0.8rem,1.9vh,1.1rem)] font-medium text-white ring-1 ring-[#F47A20]/80 ring-offset-2 ring-offset-[#09090a]" />
            <div className="min-w-0">
              <p className="text-[clamp(0.5rem,1vh,0.64rem)] font-medium uppercase tracking-[0.34em] text-[#F47A20]">Próximo atendimento · {ordinal(position(nextRow))}</p>
              <p className="truncate text-[clamp(1.2rem,3.6vh,2.2rem)] font-light leading-tight tracking-[-0.03em]">{nextRow.broker_name}</p>
            </div>
          </div>
        ) : (
          <p className="order-last w-full text-center text-[clamp(0.8rem,1.8vh,1rem)] font-light text-white/50 md:order-none md:mx-auto md:w-auto">Nenhum corretor presente no momento</p>
        )}
      </header>

      {loading ? (
        <div className="relative z-10 grid flex-1 place-items-center" role="status" aria-label="Carregando roleta"><Loader2 className="size-7 animate-spin text-[#F47A20]" /></div>
      ) : error ? (
        <div className="relative z-10 grid flex-1 place-items-center px-6 text-center" role="alert">
          <div><h2 className="text-xl font-light">A transmissão ainda não está disponível</h2><p className="mt-2 text-neutral-600">A Roleta Live precisa ser ativada no banco de dados.</p></div>
        </div>
      ) : !activeRows.length && !absentRows.length ? (
        <div className="relative z-10 grid flex-1 place-items-center px-6 text-center">
          <div>
            <Sparkles className="mx-auto size-6 text-[#F47A20]" />
            <h2 className="mt-5 text-2xl font-light tracking-[-0.02em]">A roleta de hoje ainda não foi sorteada</h2>
            <p className="mt-2 text-neutral-600">Quando o gestor gerar a ordem, ela aparece aqui automaticamente.</p>
          </div>
        </div>
      ) : (
        <section aria-label="Ordem de atendimento" className="relative z-10 flex min-h-0 flex-1 flex-col px-[clamp(1.2rem,3.2vw,4rem)] pb-[clamp(0.6rem,1.4vh,1rem)] pt-[clamp(0.7rem,1.8vh,1.3rem)]">
          <div className="mb-[clamp(0.5rem,1.3vh,0.9rem)] flex flex-wrap items-center gap-x-[clamp(0.9rem,1.6vw,1.6rem)] gap-y-1.5 text-[clamp(0.6rem,1.2vh,0.78rem)]">
            <p className="font-medium uppercase tracking-[0.32em] text-neutral-600">Ordem do dia <span className="text-neutral-900">· {activeRows.length}</span></p>
            <span aria-hidden="true" className="h-px min-w-6 flex-1 bg-gradient-to-r from-neutral-300 to-transparent" />
            {(["present", "back_soon", "visit", "service", "absent"] as const).map((status) => (
              <p key={status} className="flex items-center gap-1.5 text-neutral-600">
                <span className={cn("size-1.5 rounded-full", STATUS[status].dot)} />
                {STATUS[status].label}
                <strong className="font-semibold tabular-nums text-neutral-900">{counts[status]}</strong>
              </p>
            ))}
            {drawnAt ? <p className="text-neutral-600">Sorteada às {formatTime(drawnAt)}</p> : null}
          </div>

          <div ref={gridRef} className="min-h-0 flex-1 overflow-hidden">
            {activeRows.length ? (
              <ol
                className="grid h-full"
                style={{
                  maxWidth: listMaxWidth,
                  marginInline: "auto",
                  columnGap: gap * 2,
                  rowGap: gap,
                  gridAutoFlow: "column",
                  gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${layout.rows}, ${layout.cardHeight}px)`,
                  alignContent: "center",
                  fontSize: font,
                }}
              >
                {activeRows.map((row) => {
                  const isNext = row.entry_id === nextRow?.entry_id;
                  const unavailable = row.status !== "present";
                  return (
                    <li
                      key={row.entry_id}
                      className={cn(
                        "relative flex min-w-0 items-center overflow-hidden rounded-[0.9em] transition-colors",
                        isNext
                          ? "bg-[#0b0b0c] text-white shadow-[0_22px_44px_-22px_rgba(244,122,32,0.6),0_2px_6px_rgba(0,0,0,0.25)] ring-1 ring-[#F47A20]/50"
                          : "bg-card shadow-[0_1px_2px_rgba(20,16,10,0.05),0_14px_30px_-22px_rgba(20,16,10,0.3)] ring-1 ring-black/[0.05]",
                        unavailable && "bg-white/70",
                      )}
                      style={{ gap: "0.75em", paddingInline: "0.9em" }}
                    >
                      {isNext ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[0.28em] bg-gradient-to-b from-[#ffb072] via-[#F47A20] to-[#c75a0a]" /> : null}
                      <span className={cn("w-[1.9em] shrink-0 text-right font-extralight tabular-nums tracking-[-0.04em]", isNext ? "text-[#F47A20]" : "text-neutral-600")}>{ordinal(position(row))}</span>
                      {compact ? null : (
                        <BrokerAvatar
                          name={row.broker_name}
                          photoUrl={row.photo_url}
                          className={cn("size-[1.95em] shrink-0 text-[0.55em] font-medium ring-2 ring-offset-2", isNext ? "bg-[#1b1b1d] text-white ring-[#F47A20] ring-offset-[#0b0b0c]" : "bg-neutral-100 text-neutral-700 ring-neutral-200 ring-offset-white", unavailable && "opacity-50")}
                        />
                      )}
                      <span title={row.broker_name} className={cn("min-w-0 flex-1 truncate font-normal leading-tight tracking-[-0.015em]", isNext ? "text-white" : unavailable ? "text-neutral-600" : "text-neutral-900")}>{row.broker_name}</span>
                      {compact ? (
                        <span className={cn("size-[0.7em] shrink-0 rounded-full", isNext ? "bg-[#F47A20]" : STATUS[row.status].dot)} role="img" aria-label={isNext ? "Próximo" : STATUS[row.status].label} />
                      ) : (
                        <span className={cn("flex shrink-0 items-center gap-[0.5em] rounded-full px-[0.95em] py-[0.38em] text-[0.5em] font-semibold uppercase tracking-[0.16em] ring-1", isNext ? "bg-[#F47A20] text-[#16130f] ring-[#F47A20]" : STATUS[row.status].chip)}>
                          <span className={cn("size-[0.8em] shrink-0 rounded-full", isNext ? "bg-black/70" : STATUS[row.status].dot)} />
                          {isNext ? "Próximo" : STATUS[row.status].label}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className="grid h-full place-items-center rounded-2xl border border-dashed border-neutral-300 text-neutral-600">Nenhum corretor na ordem de atendimento.</div>
            )}
          </div>
        </section>
      )}

      <footer className="relative z-10 flex shrink-0 items-center justify-between gap-6 border-t border-black/[0.06] bg-[#efece6] px-[clamp(1.2rem,3.2vw,4rem)] py-[clamp(0.35rem,0.9vh,0.65rem)] text-[clamp(0.6rem,1.15vh,0.76rem)] text-neutral-600">
        <p className="min-w-0 truncate">
          {absentRows.length ? (<><span className="font-medium uppercase tracking-[0.24em] text-neutral-600">Ausentes</span><span className="ml-3 text-neutral-600">{absentRows.map((row) => row.broker_name).join("  ·  ")}</span></>) : "Todos os corretores da roleta estão na ordem"}
        </p>
        <p className="shrink-0 tabular-nums">Atualizado às {updatedAt ? formatTime(updatedAt) : "—"}</p>
      </footer>
    </main>
  );
}
