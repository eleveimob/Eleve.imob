import { dateBR } from "@/lib/format";
import { daysBetween } from "@/lib/financialPeriod";

/** Peças pequenas da tela do Financeiro (vencimento e variação). */
export function DueLine({ due, today }: { due: string; today: string }) {
  const late = daysBetween(due.slice(0, 10), today);
  return (
    <p className="mt-1.5 text-[10px]" style={{ color: late > 0 ? "#d65454" : undefined }}>
      Comissão prevista p/ {dateBR(due)}
      {late > 0 ? ` · ${late} dia(s) de atraso` : ""}
    </p>
  );
}

/** "+12,5% vs mês anterior" (verde quando a variação é boa, vermelho quando é ruim). */
export function DeltaBadge({
  value,
  goodWhenUp = true,
  dark = false,
}: {
  value: number | null;
  goodWhenUp?: boolean;
  dark?: boolean;
}) {
  if (value === null)
    return (
      <span className={`text-[10px] ${dark ? "text-white/60" : "text-muted-foreground"}`}>
        sem base no mês anterior
      </span>
    );
  const good = value === 0 ? null : value > 0 === goodWhenUp;
  const color =
    good === null
      ? dark
        ? "rgba(255,255,255,.6)"
        : "#64748b"
      : good
        ? dark
          ? "#6ee7b7"
          : "#159a68"
        : dark
          ? "#fda4af"
          : "#d65454";
  return (
    <span className="text-[10px] font-bold" style={{ color }}>
      {value > 0 ? "▲" : value < 0 ? "▼" : "■"}{" "}
      {Math.abs(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs mês anterior
    </span>
  );
}

// Geradores de PDF carregados só no clique (o jsPDF não pesa na abertura da página).
