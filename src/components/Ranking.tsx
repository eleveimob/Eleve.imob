import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  Crown,
  Medal,
  Minus,
  Target,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { brl } from "@/lib/format";
import { formatFractionalCount, type RankEntry, type RankMode } from "@/lib/ranking";
import { cn } from "@/lib/utils";

export type RankingGoal = {
  salesTarget: number;
  vgvTarget: number;
};

export type RankKind = "sales" | "rentals";

export function RankModeToggle({ value, onChange, kind = "sales" }: { value: RankMode; onChange: (mode: RankMode) => void; kind?: RankKind }) {
  const options: Array<{ key: RankMode; label: string }> = kind === "rentals"
    ? [{ key: "count", label: "Nº de locações" }, { key: "vgv", label: "Aluguéis" }]
    : [{ key: "count", label: "Nº de vendas" }, { key: "vgv", label: "VGV" }];

  return (
    <div className="inline-flex rounded-2xl border border-[#0b2c52]/10 bg-white/90 p-1.5 shadow-[0_16px_44px_-28px_rgba(4,29,61,.7)] backdrop-blur-xl">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          onClick={() => onChange(option.key)}
          className={cn(
            "rounded-xl px-4 py-2 text-xs font-bold transition-all duration-300 sm:px-5",
            value === option.key
              ? "bg-zinc-950 text-white shadow-[0_10px_24px_-14px_rgba(6,31,66,.95)]"
              : "text-slate-500 hover:bg-zinc-950/[0.055] hover:text-zinc-900",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function goalValues(entry: RankEntry, goal: RankingGoal | undefined, mode: RankMode) {
  const target = mode === "vgv" ? goal?.vgvTarget ?? 0 : goal?.salesTarget ?? 0;
  const current = mode === "vgv" ? entry.signedVgv : entry.signedCount;
  const raw = target > 0 ? (current / target) * 100 : 0;
  return {
    target,
    current,
    pct: Math.round(raw),
    width: Math.min(100, Math.max(0, raw)),
  };
}

function GoalStatus({
  current,
  target,
  periodClosed,
  dark = false,
}: {
  current: number;
  target: number;
  periodClosed?: boolean;
  dark?: boolean;
}) {
  if (!target) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-bold uppercase tracking-[0.08em]",
          dark ? "border-white/10 bg-white/[0.06] text-white/55" : "border-slate-200 bg-slate-100 text-slate-500",
        )}
      >
        <Minus className="size-3" /> Sem meta
      </span>
    );
  }

  if (current >= target) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-bold uppercase tracking-[0.08em]",
          dark ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-200" : "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
        )}
      >
        <CheckCircle2 className="size-3" /> Meta batida
      </span>
    );
  }

  if (periodClosed) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-bold uppercase tracking-[0.08em]",
          dark ? "border-rose-300/20 bg-rose-300/10 text-rose-200" : "border-rose-500/20 bg-rose-500/10 text-rose-700",
        )}
      >
        <AlertTriangle className="size-3" /> Não batida
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-bold uppercase tracking-[0.08em]",
        dark ? "border-orange-300/20 bg-orange-300/10 text-orange-200" : "border-orange-500/20 bg-orange-500/10 text-orange-500",
      )}
    >
      <TrendingUp className="size-3" /> Em andamento
    </span>
  );
}

function GoalProgress({
  entry,
  goal,
  mode,
  periodClosed,
  dark = false,
  compact = false,
}: {
  entry: RankEntry;
  goal?: RankingGoal;
  mode: RankMode;
  periodClosed?: boolean;
  dark?: boolean;
  compact?: boolean;
}) {
  const { target, current, pct, width } = goalValues(entry, goal, mode);
  const achieved = target > 0 && current >= target;
  const missed = target > 0 && Boolean(periodClosed) && current < target;

  return (
    <div className="w-full">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-[0.12em]",
            dark ? "text-white/50" : "text-slate-500",
          )}
        >
          <Target className="size-3" /> Meta
        </span>
        <GoalStatus current={current} target={target} periodClosed={periodClosed} dark={dark} />
      </div>

      {target > 0 ? (
        <>
          <div className={cn("overflow-hidden rounded-full", compact ? "h-1.5" : "h-2", dark ? "bg-white/[0.1]" : "bg-zinc-950/[0.08]")}>
            <div
              className={cn(
                "h-full rounded-full transition-[width] duration-700",
                achieved
                  ? "bg-gradient-to-r from-emerald-500 to-teal-300"
                  : missed
                    ? "bg-gradient-to-r from-rose-500 to-red-300"
                    : "bg-gradient-to-r from-orange-700 via-orange-500 to-orange-400",
              )}
              style={{ width: `${width}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-3">
            <span className={cn("truncate text-[10px]", dark ? "text-white/60" : "text-slate-500")}>
              {mode === "vgv" ? `${brl(current)} de ${brl(target)}` : `${formatFractionalCount(current)} de ${formatFractionalCount(target)} vendas`}
            </span>
            <span
              className={cn(
                "num shrink-0 text-xs font-black",
                achieved ? "text-emerald-500" : missed ? "text-rose-500" : dark ? "text-orange-200" : "text-[#08768a]",
              )}
            >
              {pct}%
            </span>
          </div>
        </>
      ) : (
        <p className={cn("text-[10px]", dark ? "text-white/60" : "text-slate-400")}>Meta ainda não definida.</p>
      )}
    </div>
  );
}

function PodiumCard({
  entry,
  place,
  mode,
  goal,
  periodClosed,
  kind = "sales",
  hideNumbers = false,
  salesOnly = false,
  linkBrokers = true,
}: {
  entry: RankEntry;
  place: 1 | 2 | 3;
  mode: RankMode;
  goal?: RankingGoal;
  periodClosed?: boolean;
  kind?: RankKind;
  hideNumbers?: boolean;
  salesOnly?: boolean;
  linkBrokers?: boolean;
}) {
  const rentals = kind === "rentals";
  const basic = rentals || salesOnly;
  const first = place === 1;
  const second = place === 2;
  const positionLabel = `${place}º`;
  const medalLabel = first ? "Campeão do período" : second ? "Vice-líder" : "3º colocado";

  return (
    <article
      className={cn(
        "group relative flex h-full flex-col overflow-hidden rounded-[1.7rem] border transition-all duration-300",
        first
          ? "border-orange-300/25 bg-[#050b16] text-white shadow-[0_32px_80px_-38px_rgba(0,0,0,.72)] lg:-translate-y-5"
          : "border-white/10 bg-white/[0.96] text-foreground shadow-[0_24px_70px_-44px_rgba(4,29,61,.7)] hover:-translate-y-1",
      )}
    >
      {first ? (
        <>
          <div className="pointer-events-none absolute -right-16 -top-20 size-44 rounded-full bg-orange-300/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-12 size-44 rounded-full bg-[#dbb64e]/10 blur-3xl" />
          <div className="absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-[#f1cf71]/75 to-transparent" />
        </>
      ) : null}

      <div className={cn("relative pb-5 pt-5 sm:px-6", first ? "px-5 sm:pt-6" : "px-2.5 md:px-5")}>
        <div className="flex items-center justify-between gap-3">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.12em]",
              first
                ? "border-[#efcf72]/25 bg-[#efcf72]/10 text-[#f5da8b]"
                : second
                  ? "border-slate-200 bg-slate-100 text-slate-600"
                  : "border-orange-200 bg-orange-50 text-orange-700",
            )}
          >
            {first ? <Crown className="size-3.5" /> : <Medal className="size-3.5" />}
            <span className={cn(!first && "hidden md:inline")}>{medalLabel}</span>
          </span>
          <span
            className={cn(
              "num font-black tracking-[-0.06em]", first ? "text-3xl" : "text-2xl md:text-3xl",
              first ? "text-[#f2cf72]" : second ? "text-slate-400" : "text-orange-500",
            )}
          >
            {positionLabel}
          </span>
        </div>

        <div className="mt-5 flex flex-col items-center text-center">
          <div className="relative">
            {first ? (
              <Crown className="absolute -top-6 left-1/2 size-7 -translate-x-1/2 text-[#f1cd6a] drop-shadow-[0_5px_10px_rgba(239,205,106,.25)]" />
            ) : null}
            <BrokerAvatar
              name={entry.broker.name}
              photoUrl={entry.broker.photo_url}
              className={cn(
                "shrink-0 ring-offset-4",
                first
                  ? "size-24 ring-4 ring-[#efcf72]/85 ring-offset-[#08284b]"
                  : second
                    ? "size-16 ring-4 ring-slate-300 ring-offset-white md:size-20"
                    : "size-16 ring-4 ring-orange-300 ring-offset-white md:size-20",
              )}
            />
            <span
              className={cn(
                "absolute -bottom-2 left-1/2 flex -translate-x-1/2 items-center justify-center rounded-full border-2 px-2.5 py-1 text-[9px] font-black shadow-lg",
                first
                  ? "border-[#08284b] bg-[#f0ce72] text-foreground"
                  : "border-white bg-black text-white",
              )}
            >
              {positionLabel} LUGAR
            </span>
          </div>

          {linkBrokers ? <Link
            to="/corretores/$brokerId"
            params={{ brokerId: entry.broker.id }}
            className={cn(
              "mt-5 max-w-full font-black tracking-[-0.03em] transition-colors",
              first ? "block truncate text-xl text-white hover:text-orange-200" : "line-clamp-2 text-sm leading-tight text-foreground hover:text-orange-500 md:text-lg",
            )}
          >
            {entry.broker.name}
          </Link> : <p className={cn("mt-5 block max-w-full font-black tracking-[-0.03em]", first ? "truncate text-xl text-white" : "line-clamp-2 text-sm leading-tight text-foreground md:text-lg")}>{entry.broker.name}</p>}
        </div>

        {hideNumbers ? null : <div
          className={cn(
            "mt-5 grid overflow-hidden rounded-2xl border",
            basic ? (mode === "vgv" ? "grid-cols-[minmax(0,0.8fr)_minmax(0,1.7fr)]" : "grid-cols-1") : mode === "vgv" ? "grid-cols-[minmax(0,0.8fr)_minmax(0,1.7fr)_minmax(0,0.9fr)]" : "grid-cols-2",
            // 2º e 3º lugares são estreitos no celular: os números empilham.
            !first && "max-md:grid-cols-1",
            first ? "border-white/[0.08] bg-white/[0.055]" : "border-slate-200/80 bg-slate-50/80",
          )}
        >
          <div className="min-w-0 p-3 text-center">
            <p className={cn("text-[8px] font-black uppercase tracking-[0.14em]", first ? "text-white/60" : "text-slate-400")}>{rentals ? "Locações" : "Vendas"}</p>
            <p className={cn("num mt-1 text-2xl font-black tracking-[-0.04em]", first ? "text-white" : "text-foreground")}>{formatFractionalCount(entry.signedCount)}</p>
          </div>
          {mode === "vgv" ? <div className={cn("min-w-0 border-l p-3 text-center", first ? "border-white/[0.08]" : "border-slate-200/80")}>
            <p className={cn("text-[8px] font-black uppercase tracking-[0.14em]", first ? "text-white/60" : "text-slate-400")}>{rentals ? "Aluguéis" : "VGV"}</p>
            <p className={cn("num mt-1.5 whitespace-nowrap text-[13px] font-black leading-tight tracking-[-0.02em]", first ? "text-orange-100" : "text-foreground max-md:text-[11.5px]")}>{brl(entry.signedVgv)}</p>
          </div> : null}
          {basic ? null : <div className={cn("min-w-0 border-l p-3 text-center", first ? "border-white/[0.08]" : "border-slate-200/80")}>
            <p className={cn("text-[8px] font-black uppercase tracking-[0.14em]", first ? "text-white/60" : "text-slate-400")}>Captações</p>
            <p className={cn("num mt-1 text-2xl font-black tracking-[-0.04em]", first ? "text-white" : "text-foreground")}>{formatFractionalCount(entry.captureCount ?? 0)}</p>
          </div>}
        </div>}

        {basic ? null : <div className={cn("mt-4 rounded-2xl border p-3.5", !first && "hidden md:block", first ? "border-white/[0.07] bg-black/[0.08]" : "border-slate-200/80 bg-card")}>
          <GoalProgress entry={entry} goal={goal} mode={mode} periodClosed={periodClosed} dark={first} compact />
        </div>}
      </div>

      <div
        className={cn(
          "relative mt-auto flex items-center justify-center font-black uppercase tracking-[0.2em]",
          first
            ? "h-16 bg-[#161616] text-[9px] text-[#f2d47e]"
            : second
              ? "h-11 bg-gradient-to-b from-slate-100 to-slate-200 text-[8px] text-slate-500"
              : "h-9 bg-gradient-to-b from-orange-50 to-orange-100 text-[8px] text-orange-700",
        )}
      >
        {first ? "1º lugar" : second ? "2º lugar" : "3º lugar"}
      </div>
    </article>
  );
}

export function Podium({
  entries,
  mode,
  onModeChange,
  goals = {},
  periodClosed = false,
  kind = "sales",
  hideNumbers = false,
  salesOnly = false,
  linkBrokers = true,
  extra,
}: {
  entries: RankEntry[];
  mode: RankMode;
  onModeChange?: (mode: RankMode) => void;
  goals?: Record<string, RankingGoal>;
  periodClosed?: boolean;
  kind?: RankKind;
  hideNumbers?: boolean;
  /** Ranking de vendas sem captações nem metas (visão do gerente). */
  salesOnly?: boolean;
  /** Nomes com link para o perfil do corretor (só para quem pode abrir o perfil). */
  linkBrokers?: boolean;
  /** Controles extras (ex.: Mês/Ano) ao lado do alternador de ordenação. */
  extra?: ReactNode;
}) {
  const rentals = kind === "rentals";
  const top = entries.slice(0, 3);
  if (!top.length) return null;

  const first = top[0];
  const second = top[1];
  const third = top[2];

  return (
    <section className="relative isolate overflow-hidden rounded-[2rem] border border-black/10 bg-[linear-gradient(145deg,#eef5f8_0%,#f8fbfc_45%,#edf7f8_100%)] p-3 pt-5 shadow-[0_30px_90px_-55px_rgba(4,29,61,.58)] sm:p-6 lg:p-8">
      <div className="pointer-events-none absolute -right-24 -top-28 size-80 rounded-full bg-orange-300/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-36 left-[15%] size-80 rounded-full bg-zinc-950/[0.07] blur-3xl" />

      <div className="relative flex flex-col gap-4 border-b border-black/[0.08] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Trophy className="size-4 text-[#c79d2f]" />
            <p className="text-[9px] font-black uppercase tracking-[0.24em] text-orange-700 dark:text-orange-500">Classificação oficial</p>
          </div>
          <h3 className="mt-2 text-2xl font-black tracking-[-0.045em] text-foreground sm:text-[2rem]">{rentals ? "Ranking geral de locações" : "Ranking geral de vendas"}</h3>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500">{rentals ? "Só locações assinadas, pelo mês civil do contrato; corretores parceiros dividem a locação em partes iguais." : mode === "vgv" ? "Fifty contabiliza 50% do VGV para cada corretor." : "Fifty contabiliza 0,5 venda para cada corretor."}</p>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          {extra}
          {onModeChange && !hideNumbers ? <RankModeToggle value={mode} onChange={onModeChange} kind={kind} /> : null}
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-black/10 bg-white/75 px-3 py-1.5 text-[8px] font-black uppercase tracking-[0.12em] text-[#0b335c]/55 shadow-sm backdrop-blur">
            <TrendingUp className="size-3 text-orange-500" />
            Ordenado por {rentals ? (mode === "vgv" ? "aluguéis" : "locações") : mode === "vgv" ? "VGV" : "vendas"}
          </div>
        </div>
      </div>

      <div className="relative mt-6 grid grid-cols-2 gap-3 md:mt-10 md:grid-cols-3 md:items-end md:gap-4 lg:gap-5">
        {second ? (
          <div className="order-2 min-w-0 md:order-1">
            <PodiumCard kind={kind} hideNumbers={hideNumbers} salesOnly={salesOnly} linkBrokers={linkBrokers} entry={second} place={2} mode={mode} goal={goals[second.broker.id]} periodClosed={periodClosed} />
          </div>
        ) : <div className="hidden md:block" />}

        <div className="order-1 col-span-2 min-w-0 md:order-2 md:col-span-1">
          <PodiumCard kind={kind} hideNumbers={hideNumbers} salesOnly={salesOnly} linkBrokers={linkBrokers} entry={first} place={1} mode={mode} goal={goals[first.broker.id]} periodClosed={periodClosed} />
        </div>

        {third ? (
          <div className="order-3 min-w-0">
            <PodiumCard kind={kind} hideNumbers={hideNumbers} salesOnly={salesOnly} linkBrokers={linkBrokers} entry={third} place={3} mode={mode} goal={goals[third.broker.id]} periodClosed={periodClosed} />
          </div>
        ) : <div className="hidden md:block" />}
      </div>
    </section>
  );
}

function PositionBadge({ position }: { position: number }) {
  if (position === 1) {
    return (
      <span className="num flex size-10 items-center justify-center rounded-xl border border-[#d8b450]/25 bg-zinc-950 text-xs font-black text-[#f0ce72] shadow-[0_10px_24px_-16px_rgba(4,29,61,.8)]">
        1º
      </span>
    );
  }

  if (position === 2) {
    return <span className="num flex size-10 items-center justify-center rounded-xl bg-slate-200 text-xs font-black text-slate-600">2º</span>;
  }

  if (position === 3) {
    return <span className="num flex size-10 items-center justify-center rounded-xl bg-orange-100 text-xs font-black text-orange-700">3º</span>;
  }

  return (
    <span className="num flex size-10 items-center justify-center rounded-xl bg-zinc-950/[0.06] text-xs font-black text-zinc-900">
      {position > 0 ? `${position}º` : "—"}
    </span>
  );
}

/** Linha do ranking no celular: posição, corretor, meta numa barra fina e os números à direita. */
function MobileRankingRow({ entry, mode, goal, periodClosed }: { entry: RankEntry; mode: RankMode; goal?: RankingGoal; periodClosed?: boolean }) {
  const { target, current, pct, width } = goalValues(entry, goal, mode);
  const achieved = target > 0 && current >= target;
  const missed = target > 0 && Boolean(periodClosed) && !achieved;
  const captures = entry.captureCount ?? 0;
  return (
    <div data-testid="ranking-row-mobile" className="flex items-center gap-3 border-b border-slate-200/75 px-3 py-3 last:border-b-0 md:hidden">
      <div className="shrink-0"><PositionBadge position={entry.position} /></div>
      <BrokerAvatar name={entry.broker.name} photoUrl={entry.broker.photo_url} className="size-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <Link to="/corretores/$brokerId" params={{ brokerId: entry.broker.id }} className="block truncate text-sm font-black text-zinc-900">{entry.broker.name}</Link>
        {target > 0 ? (
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-950/[0.08]">
              <div className={cn("h-full rounded-full", achieved ? "bg-emerald-500" : missed ? "bg-rose-500" : "bg-orange-500")} style={{ width: `${width}%` }} />
            </div>
            <span className={cn("num shrink-0 text-[11px] font-black", achieved ? "text-emerald-600" : missed ? "text-rose-600" : "text-slate-500")}>{pct}%</span>
          </div>
        ) : <p className="mt-0.5 truncate text-[11px] text-slate-400">Sem meta definida</p>}
      </div>
      <div className="shrink-0 text-right">
        {mode === "vgv"
          ? <p className="num whitespace-nowrap text-[13px] font-black leading-tight text-orange-500">{brl(entry.signedVgv)}</p>
          : <p className="num text-lg font-black leading-tight text-orange-500">{formatFractionalCount(entry.signedCount)}<span className="ml-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">{entry.signedCount === 1 ? "venda" : "vendas"}</span></p>}
        <p className="num mt-0.5 whitespace-nowrap text-[11px] font-semibold text-slate-500">{mode === "vgv" ? `${formatFractionalCount(entry.signedCount)} vend. · ` : ""}{formatFractionalCount(captures)} capt.</p>
      </div>
    </div>
  );
}

export function RankingList({
  entries,
  mode,
  goals = {},
  periodClosed = false,
}: {
  entries: RankEntry[];
  mode: RankMode;
  goals?: Record<string, RankingGoal>;
  periodClosed?: boolean;
}) {
  if (!entries.length) return null;

  return (
    <section className="overflow-hidden rounded-[1.7rem] border border-slate-200/80 bg-card shadow-[0_24px_70px_-46px_rgba(15,39,66,.38)]">
      <div className="flex flex-col gap-2 border-b border-slate-200/80 bg-[#050b16] px-5 py-4 text-white sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[8px] font-black uppercase tracking-[0.2em] text-orange-200/65">Leaderboard</p>
          <h4 className="mt-1 text-base font-black tracking-[-0.02em]">Classificação completa</h4>
        </div>
        <p className="text-[10px] text-white/60">Todos os corretores classificados no período</p>
      </div>

      <div className={cn("hidden items-center gap-4 border-b border-slate-200/80 bg-slate-50/85 px-5 py-3 md:grid", mode === "vgv" ? "grid-cols-[4rem_minmax(0,1fr)_8rem_10rem_8rem_13rem]" : "grid-cols-[4rem_minmax(0,1fr)_8rem_8rem_13rem]")}>
        <span className="text-[8px] font-black uppercase tracking-[0.14em] text-slate-400">Posição</span>
        <span className="text-[8px] font-black uppercase tracking-[0.14em] text-slate-400">Corretor</span>
        <span className="text-right text-[8px] font-black uppercase tracking-[0.14em] text-slate-400">Vendas</span>
        {mode === "vgv" ? <span className="text-right text-[8px] font-black uppercase tracking-[0.14em] text-slate-400">VGV</span> : null}
        <span className="text-right text-[8px] font-black uppercase tracking-[0.14em] text-slate-400">Captações</span>
        <span className="text-[8px] font-black uppercase tracking-[0.14em] text-slate-400">Meta do período</span>
      </div>

      {entries.map((entry) => (
        <MobileRankingRow key={entry.broker.id} entry={entry} mode={mode} goal={goals[entry.broker.id]} periodClosed={periodClosed} />
      ))}

      {entries.map((entry, index) => (
        <div
          key={entry.broker.id}
          className={cn(
            "group hidden gap-4 px-5 py-4 transition-colors hover:bg-zinc-950/[0.025] md:grid md:items-center",
            mode === "vgv" ? "md:grid-cols-[4rem_minmax(0,1fr)_8rem_10rem_8rem_13rem]" : "md:grid-cols-[4rem_minmax(0,1fr)_8rem_8rem_13rem]",
            index !== entries.length - 1 && "border-b border-slate-200/75",
          )}
        >
          <div>
            <PositionBadge position={entry.position} />
          </div>

          <div className="flex min-w-0 items-center gap-3">
            <BrokerAvatar
              name={entry.broker.name}
              photoUrl={entry.broker.photo_url}
              className={cn(
                "size-11 shrink-0 ring-2 ring-offset-2 ring-offset-white",
                entry.position === 1 ? "ring-[#e0bd5b]" : entry.position === 2 ? "ring-slate-300" : entry.position === 3 ? "ring-orange-300" : "ring-slate-100",
              )}
            />
            <div className="min-w-0">
              <Link
                to="/corretores/$brokerId"
                params={{ brokerId: entry.broker.id }}
                className="block truncate text-sm font-black tracking-[-0.015em] text-zinc-900 hover:text-orange-500"
              >
                {entry.broker.name}
              </Link>
              <p className="mt-0.5 text-[9px] text-slate-400">{entry.position > 0 ? `${entry.position}º colocado` : "Sem posição"}</p>
            </div>
          </div>

          <div className="text-right">
            <p className={cn("num text-lg font-black", mode === "count" ? "text-orange-500" : "text-zinc-900")}>{formatFractionalCount(entry.signedCount)}</p>
            <p className="text-[9px] text-slate-400">confirmadas</p>
          </div>
          {mode === "vgv" ? <div className="text-right">
            <p className="num text-sm font-black text-orange-500">{brl(entry.signedVgv)}</p>
            <p className="text-[9px] text-slate-400">volume vendido</p>
          </div> : null}
          <div className="text-right">
            <p className="num text-lg font-black text-zinc-900">{formatFractionalCount(entry.captureCount ?? 0)}</p>
            <p className="text-[9px] text-slate-400">no período</p>
          </div>

          <div className="md:min-w-0">
            <GoalProgress
              entry={entry}
              goal={goals[entry.broker.id]}
              mode={mode}
              periodClosed={periodClosed}
              compact
            />
          </div>
        </div>
      ))}
    </section>
  );
}

export function EmptyRanking() {
  return (
    <div className="rounded-[1.6rem] border border-slate-200/80 bg-card px-6 py-14 text-center shadow-sm">
      <div className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-zinc-950/[0.06]">
        <Trophy className="size-5 text-zinc-900" />
      </div>
      <p className="mt-4 text-sm font-semibold text-zinc-900">Nenhum resultado neste período</p>
      <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">Os resultados aparecerão aqui assim que houver vendas assinadas.</p>
    </div>
  );
}
