// Peças visuais compartilhadas das abas do Financeiro: poucas, sem caixa dentro de caixa.
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

export function ChartFallback({ height = "h-64" }: { height?: string }) {
  return (
    <div
      className={`${height} flex w-full animate-pulse items-center justify-center rounded-2xl bg-muted/50`}
      role="status"
      aria-label="Carregando gráfico"
    >
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
}

export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const points = values
    .map(
      (value, index) =>
        `${(index / Math.max(1, values.length - 1)) * 100},${28 - ((value - min) / span) * 24 - 2}`,
    )
    .join(" ");
  return (
    <svg
      viewBox="0 0 100 28"
      className="h-8 w-full overflow-visible"
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      <polyline
        points={points}
        fill="none"
        stroke="#183059"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function Delta({
  value,
  goodWhenUp = true,
}: {
  value: number | null;
  goodWhenUp?: boolean;
}) {
  if (value === null)
    return <span className="text-[11px] text-muted-foreground">sem mês anterior</span>;
  const up = value > 0;
  const good = value === 0 ? null : up === goodWhenUp;
  const tone =
    good === null
      ? "text-muted-foreground"
      : good
        ? "text-emerald-600 dark:text-emerald-400"
        : "text-rose-600 dark:text-rose-400";
  return (
    <span className={`text-[11px] font-semibold tabular-nums ${tone}`}>
      {up ? "▲" : value < 0 ? "▼" : "■"}{" "}
      {Math.abs(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs mês anterior
    </span>
  );
}

/** Seção sem caixa: título, texto curto e o conteúdo, separados por espaço e uma linha fina. */
export function Section({
  title,
  hint,
  action,
  children,
  testId,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section className="min-w-0 border-t border-border pt-6" data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-bold tracking-tight text-foreground">{title}</h3>
          {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Tabela só para leitores de tela: os mesmos números do gráfico. */
export function SrTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: string[][];
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {head.map((cell) => (
            <th key={cell} scope="col">
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row[0]}>
            {row.map((cell, index) =>
              index === 0 ? (
                <th key={index} scope="row">
                  {cell}
                </th>
              ) : (
                <td key={index}>{cell}</td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Seleção de uma opção entre poucas (rola na horizontal no celular, sem cortar o rótulo). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string }>;
  label: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
          className={`h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500 ${value === option.value ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="py-6 text-sm text-muted-foreground">{children}</p>;
}

export function ErrorBox({ onRetry }: { onRetry?: () => void }) {
  return (
    <div role="alert" className="border-t border-border pt-6 text-sm text-foreground">
      Não foi possível carregar os dados agora.{" "}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="font-semibold underline underline-offset-2"
        >
          Tentar de novo
        </button>
      ) : null}
    </div>
  );
}
