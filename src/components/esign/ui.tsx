import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Peças visuais compartilhadas do módulo de assinatura: mesma identidade do sistema (preto, branco e laranja). */

/** Nomes e títulos digitados em minúsculas (ou tudo em maiúsculas) ficam com iniciais maiúsculas só na exibição; o que o usuário escreveu com capricho é mantido. */
export function prettyText(value: string) {
  const text = (value ?? "").trim();
  if (!text || (text !== text.toLowerCase() && text !== text.toUpperCase())) return text;
  const small = new Set(["de", "da", "do", "das", "dos", "e", "em", "para", "com"]);
  return text.toLowerCase().replace(/\p{L}[\p{L}'’-]*/gu, (word, offset: number) => (offset > 0 && small.has(word) ? word : word[0]!.toUpperCase() + word.slice(1)));
}

export const initialsOf = (name: string) => name.split(/\s+/).filter((word) => word.length > 1).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("") || "?";

/** Faixa escura de topo dos diálogos, com brilho laranja e filete na base. */
export function EsignHero({ eyebrow, title, subtitle, children, className }: { eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("relative isolate shrink-0 overflow-hidden bg-[#050b16] px-5 pb-5 pt-6 text-white sm:px-7", className)}>
      <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-orange-500/25 blur-3xl" />
      <div className="pointer-events-none absolute inset-0 opacity-[.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:28px_28px]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-orange-400 via-orange-400/40 to-transparent" />
      <div className="relative pr-8">
        {eyebrow ? <p className="mb-2 inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[.2em] text-orange-300"><span className="h-3 w-1 rounded-full bg-orange-400" />{eyebrow}</p> : null}
        <h2 className="font-display text-xl font-black leading-tight tracking-[-.035em] sm:text-2xl">{title}</h2>
        {subtitle ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-white/60">{subtitle}</p> : null}
      </div>
      {children ? <div className="relative mt-4">{children}</div> : null}
    </div>
  );
}

/** Etapas do assistente em pílulas, sobre fundo escuro. */
export function StepRail({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <ol className="flex items-center gap-1.5" aria-label="Etapas">
      {steps.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-1.5" aria-current={active ? "step" : undefined}>
            <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-black transition", done ? "bg-orange-400 text-foreground" : active ? "bg-card text-foreground ring-4 ring-orange-400/40" : "bg-white/10 text-white/50")}>{done ? <Check className="size-3.5" /> : index + 1}</span>
            <span className={cn("hidden truncate text-xs font-bold sm:inline", active ? "text-white" : done ? "text-orange-200" : "text-white/60")}>{label}</span>
            {index < steps.length - 1 ? <span className={cn("h-px min-w-3 flex-1 rounded-full", done ? "bg-orange-400/70" : "bg-white/15")} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Título de seção: filete laranja + rótulo em caixa alta, igual aos cartões do painel. */
export function SectionLabel({ children, aside, className }: { children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <h3 className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[.18em] text-muted-foreground"><span className="h-3 w-1 rounded-full bg-orange-500" />{children}</h3>
      {aside}
    </div>
  );
}

/** Cartão branco com a sombra e o raio dos demais cartões do sistema. */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-[1.35rem] border border-border bg-card shadow-[0_16px_40px_-34px_rgba(0,0,0,.55)]", className)}>{children}</div>;
}

export function Avatar({ name, tone = "idle", size = "md", color }: { name: string; tone?: "signed" | "refused" | "idle" | "active"; size?: "sm" | "md" | "lg"; color?: string }) {
  const tones = {
    signed: "bg-emerald-500 text-white ring-emerald-200",
    refused: "bg-rose-500 text-white ring-rose-200",
    active: "bg-orange-500 text-foreground ring-orange-200",
    idle: "bg-muted text-muted-foreground ring-border",
  } as const;
  const sizes = { sm: "size-7 text-[10px]", md: "size-9 text-xs", lg: "size-11 text-sm" } as const;
  return <span style={color ? { background: color, color: "#fff" } : undefined} className={cn("grid shrink-0 place-items-center rounded-full font-black ring-2", !color && tones[tone], color && "ring-white", sizes[size])}>{initialsOf(name)}</span>;
}

/** Rodapé fixo dos diálogos com ações. */
export function ActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2 border-t border-border bg-background px-5 py-3.5 sm:px-7", className)}>{children}</div>;
}
