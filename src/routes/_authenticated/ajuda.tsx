import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { BookOpen, CheckCircle2, ChevronDown, ExternalLink, GraduationCap, Lightbulb, MousePointerClick, PlayCircle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { startGuidedTour } from "@/components/GuidedTour";
import { useCurrentAccess } from "@/lib/management";
import { chaptersFor, stepsFor } from "@/lib/tourSteps";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/ajuda")({
  head: () => ({ meta: [{ title: "Tutorial e ajuda | ELEVE Gestão Imobiliária" }] }),
  component: HelpPage,
});

const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function HelpPage() {
  const access = useCurrentAccess();
  const isManager = access.data?.isManager ?? false;
  const steps = useMemo(() => stepsFor(isManager), [isManager]);
  const chapters = useMemo(() => chaptersFor(isManager), [isManager]);
  const [term, setTerm] = useState("");
  const [openIds, setOpenIds] = useState<string[]>([]);

  const query = normalize(term.trim());
  const matches = (text: string) => !query || normalize(text).includes(query);
  const visible = chapters
    .map((chapter) => {
      const chapterSteps = steps.filter((step) => step.chapter === chapter.id);
      const hits = chapterSteps.filter((step) => matches([step.title, step.body, ...(step.bullets ?? []), step.tip ?? ""].join(" ")));
      return { chapter, steps: query && !matches(chapter.title + " " + chapter.summary) ? hits : chapterSteps };
    })
    .filter((item) => item.steps.length);
  const allOpen = visible.length > 0 && visible.every((item) => openIds.includes(item.chapter.id));
  const toggle = (id: string) => setOpenIds((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));

  return (
    <div className="space-y-7">
      <header className="relative overflow-hidden rounded-[2rem] border border-[#dce6ef] eleve-hero px-6 py-7 text-white shadow-[0_22px_60px_-48px_rgba(0,0,0,.48)] sm:px-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-orange-300/15 blur-3xl" />
        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-center">
          <div>
            <p className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-orange-200"><GraduationCap className="size-3.5" /> Central de ajuda</p>
            <h1 className="mt-2 text-3xl font-black tracking-[-0.04em] sm:text-4xl">Tutorial e ajuda</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/70">O passo a passo completo de cada área do sistema. Em qualquer assunto, clique em “Mostrar na tela” para ver a demonstração guiada, com as partes iluminadas e setas indicando onde clicar.</p>
          </div>
          <div className="flex flex-col gap-2.5">
            <Button className="h-11 rounded-xl bg-card font-bold text-foreground hover:bg-orange-50" onClick={() => startGuidedTour()}><PlayCircle className="size-4" /> Iniciar tour completo</Button>
            <p className="text-center text-[11px] text-white/60">{chapters.length} assuntos · {steps.length} passos</p>
          </div>
        </div>
      </header>

      <div className="surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Procure uma dúvida: comissão, proposta, backup, Fifty…" className="pl-9" /></div>
        <Button variant="outline" className="rounded-xl" onClick={() => setOpenIds(allOpen ? [] : visible.map((item) => item.chapter.id))}><BookOpen className="size-4" /> {allOpen ? "Recolher tudo" : "Expandir tudo"}</Button>
      </div>

      {visible.length ? (
        <div className="space-y-3">
          {visible.map(({ chapter, steps: chapterSteps }) => {
            const number = chapters.findIndex((item) => item.id === chapter.id) + 1;
            const expanded = Boolean(query) || openIds.includes(chapter.id);
            return (
              <section key={chapter.id} className="overflow-hidden rounded-[1.6rem] border border-black/[0.08] bg-card shadow-[0_18px_55px_-45px_rgba(4,29,61,.5)]">
                <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
                  <button type="button" onClick={() => toggle(chapter.id)} className="flex min-w-0 flex-1 items-center gap-4 text-left" aria-expanded={expanded}>
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-black text-sm font-black text-white">{number}</span>
                    <span className="min-w-0">
                      <span className="block text-base font-black text-foreground">{chapter.title}</span>
                      <span className="block text-xs text-muted-foreground">{chapter.summary} · {chapterSteps.length} {chapterSteps.length === 1 ? "passo" : "passos"}</span>
                    </span>
                    <ChevronDown className={cn("ml-auto size-5 shrink-0 text-slate-400 transition-transform", expanded && "rotate-180")} />
                  </button>
                  <div className="flex shrink-0 gap-2">
                    {chapter.route ? <Button asChild variant="ghost" size="sm" className="rounded-xl text-xs"><Link to={chapter.route as never}><ExternalLink className="size-3.5" /> Abrir tela</Link></Button> : null}
                    <Button size="sm" className="rounded-xl bg-black text-xs" onClick={() => startGuidedTour(chapter.id)}><MousePointerClick className="size-3.5" /> Mostrar na tela</Button>
                  </div>
                </div>
                {expanded ? (
                  <ol className="space-y-3 border-t border-slate-100 bg-[#fafcfe] p-5">
                    {chapterSteps.map((step, position) => (
                      <li key={step.id} className="flex gap-3">
                        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-orange-100 text-[11px] font-black text-[#0a6471]">{position + 1}</span>
                        <div className="min-w-0 space-y-1.5">
                          <p className="text-sm font-black text-foreground">{step.title}</p>
                          <p className="text-[13px] leading-relaxed text-[#2c3a52]">{step.body}</p>
                          {step.bullets?.length ? <ul className="space-y-1">{step.bullets.map((bullet) => <li key={bullet} className="flex gap-2 text-[12.5px] leading-snug text-[#2c3a52]"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[#0a6471]" />{bullet}</li>)}</ul> : null}
                          {step.tip ? <p className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900"><Lightbulb className="mt-0.5 size-3.5 shrink-0" />{step.tip}</p> : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="surface p-12 text-center text-sm text-muted-foreground">Nenhum assunto encontrado para “{term}”. Tente outra palavra.</div>
      )}
    </div>
  );
}
