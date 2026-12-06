import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, Clock3, LayoutGrid, MousePointerClick, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { GuidedTour, startGuidedTour } from "@/components/GuidedTour";
import { chaptersFor, stepsFor, type TourChapterId } from "@/lib/tourSteps";
import { supabase } from "@/integrations/supabase/client";

const storageKey = (userId: string) => `eleve:tutorial:v2:${userId}`;

/** Abre a tela de boas-vindas do tutorial (menu "Tutorial do sistema"). */
export function openWelcomeTutorial() {
  window.dispatchEvent(new Event("eleve:open-tutorial"));
}

/**
 * Primeiro login: tela de boas-vindas com a ilustração do sistema e as opções de tour.
 * O tour em si (GuidedTour) percorre as telas reais, iluminando cada parte com setas.
 */
export function WelcomeTutorial({ userId, isManager, ready }: { userId?: string | null; isManager: boolean; ready: boolean }) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const steps = useMemo(() => stepsFor(isManager), [isManager]);
  const chapters = useMemo(() => chaptersFor(isManager), [isManager]);
  const minutes = Math.max(5, Math.round((steps.length * 12) / 60));

  useEffect(() => {
    if (!ready || !userId) return;
    let active = true;

    const checkFirstAccess = async () => {
      const { data, error } = await supabase
        .from("user_onboarding")
        .select("tutorial_seen_at")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        // Enquanto uma migration nova ainda não estiver disponível, evita repetir no mesmo navegador.
        let seen = true;
        try { seen = window.localStorage.getItem(storageKey(userId)) === "done"; } catch { /* storage indisponível */ }
        if (active && !seen) { setPicking(false); setOpen(true); }
        return;
      }

      if (data?.tutorial_seen_at || !active) return;

      // Marca no primeiro carregamento, não no fim do tour: fechar, trocar de tela ou sair
      // não fará a mensagem automática reaparecer. O menu sempre permite abrir novamente.
      const { error: markError } = await supabase
        .from("user_onboarding")
        .upsert({ user_id: userId, tutorial_seen_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (markError || !active) return;
      try { window.localStorage.setItem(storageKey(userId), "done"); } catch { /* sem armazenamento */ }
      setPicking(false);
      setOpen(true);
    };

    void checkFirstAccess();
    return () => { active = false; };
  }, [ready, userId]);

  useEffect(() => {
    const show = () => { setPicking(false); setOpen(true); };
    window.addEventListener("eleve:open-tutorial", show);
    return () => window.removeEventListener("eleve:open-tutorial", show);
  }, []);

  const later = () => {
    if (userId) { try { window.localStorage.setItem(storageKey(userId), "done"); } catch { /* sem armazenamento */ } }
    setOpen(false);
  };
  const begin = (chapter?: TourChapterId) => {
    setOpen(false);
    window.setTimeout(() => startGuidedTour(chapter), 220);
  };

  return (
    <>
      <GuidedTour isManager={isManager} userId={userId} />
      <Dialog open={open} onOpenChange={(value) => { if (!value) later(); }}>
        <DialogContent className="max-h-[94vh] overflow-y-auto overflow-x-hidden border-0 p-0 sm:max-w-4xl [&>button]:!bg-transparent [&>button]:!text-white [&>button]:opacity-80">
          <div className="grid lg:grid-cols-[1.15fr_1fr]">
            <div className="relative overflow-hidden bg-gradient-to-br from-[#050b16] via-zinc-900 to-orange-500 p-5 sm:p-7">
              <div className="pointer-events-none absolute -right-16 -top-16 size-60 rounded-full bg-orange-300/15 blur-3xl" />
              <p className="relative text-[10px] font-black uppercase tracking-[0.24em] text-orange-200">Conheça o sistema</p>
              <SystemIllustration />
              <p className="relative mt-3 text-[11px] leading-relaxed text-white/60">No tour, cada parte da tela fica iluminada e uma seta mostra exatamente onde clicar.</p>
            </div>

            <div className="flex flex-col p-6 sm:p-7">
              {picking ? (
                <>
                  <button type="button" onClick={() => setPicking(false)} className="inline-flex w-fit items-center gap-1 text-xs font-bold text-slate-500 hover:text-foreground"><ArrowLeft className="size-3.5" /> Voltar</button>
                  <DialogTitle className="mt-3 text-xl font-black tracking-[-0.02em] text-foreground">Escolha um assunto</DialogTitle>
                  <DialogDescription className="mt-1 text-sm text-muted-foreground">O tour começa direto na tela escolhida e segue a partir dela.</DialogDescription>
                  <div className="mt-4 grid gap-1.5">
                    {chapters.map((chapter, position) => (
                      <button key={chapter.id} type="button" onClick={() => begin(chapter.id)} className="group flex items-start gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-left transition hover:border-orange-300 hover:bg-orange-50/60">
                        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-black text-[10px] font-black text-white">{position + 1}</span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-foreground">{chapter.title}</span>
                          <span className="block text-[11px] leading-snug text-muted-foreground">{chapter.summary}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <p className="text-[10px] font-black uppercase tracking-[0.24em] text-orange-700 dark:text-orange-500">Bem-vindo à ELEVE</p>
                  <DialogTitle className="mt-2 text-2xl font-black leading-tight tracking-[-0.03em] text-foreground">Vamos te mostrar o sistema, tela por tela</DialogTitle>
                  <DialogDescription className="mt-3 text-[14px] leading-relaxed text-[#2c3a52]">
                    Um tour guiado pelas telas reais: {chapters.length} assuntos e {steps.length} passos, com setas apontando cada botão e explicações detalhadas{isManager ? " para a gestão da imobiliária" : " para o seu dia a dia de corretor"}.
                  </DialogDescription>
                  <ul className="mt-4 space-y-2 text-[13px] text-[#2c3a52]">
                    <li className="flex gap-2.5"><MousePointerClick className="mt-0.5 size-4 shrink-0 text-[#0a6471]" />As telas abrem sozinhas — você só avança.</li>
                    <li className="flex gap-2.5"><LayoutGrid className="mt-0.5 size-4 shrink-0 text-[#0a6471]" />Índice para pular direto para o assunto que quiser.</li>
                    <li className="flex gap-2.5"><Clock3 className="mt-0.5 size-4 shrink-0 text-[#0a6471]" />Cerca de {minutes} minutos para o tour completo.</li>
                    <li className="flex gap-2.5"><BookOpen className="mt-0.5 size-4 shrink-0 text-[#0a6471]" />Tudo fica documentado em Minha conta › Configurações › “Tutorial e ajuda”.</li>
                  </ul>
                  <div className="mt-auto space-y-2 pt-6">
                    <Button className="h-11 w-full rounded-xl bg-black text-sm font-bold" onClick={() => begin()}><PlayCircle className="size-4" /> Começar o tour completo</Button>
                    <div className="grid grid-cols-2 gap-2">
                      <Button variant="outline" className="h-10 rounded-xl text-sm font-bold" onClick={() => setPicking(true)}>Escolher um assunto</Button>
                      <Button asChild variant="outline" className="h-10 rounded-xl text-sm font-bold" onClick={later}><Link to="/ajuda">Ler o guia</Link></Button>
                    </div>
                    <button type="button" onClick={later} className="w-full pt-1 text-center text-xs font-semibold text-muted-foreground hover:text-foreground">Agora não — ver depois pelo menu</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Desenho do sistema com marcações numeradas e setas (menu, avisos, indicadores, ranking). */
function SystemIllustration() {
  return (
    <svg viewBox="0 0 520 330" className="relative mt-4 w-full" role="img" aria-label="Ilustração do sistema com as principais áreas marcadas">
      <defs>
        <marker id="tour-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#67e8f9" />
        </marker>
        <linearGradient id="tour-card" x1="0" x2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#eef6f9" /></linearGradient>
      </defs>
      {/* janela */}
      <rect x="10" y="14" width="500" height="300" rx="16" fill="#f7f9fc" />
      <rect x="10" y="14" width="500" height="34" rx="16" fill="#ffffff" />
      <rect x="10" y="40" width="500" height="8" fill="#ffffff" />
      <circle cx="30" cy="31" r="4" fill="#fca5a5" /><circle cx="43" cy="31" r="4" fill="#fcd34d" /><circle cx="56" cy="31" r="4" fill="#86efac" />
      {/* topo: logo, sino e avatar */}
      <rect x="140" y="24" width="70" height="14" rx="4" fill="#041d3d" />
      <circle cx="452" cy="31" r="8" fill="#e2e8f0" /><circle cx="456" cy="26" r="3" fill="#f43f5e" />
      <circle cx="482" cy="31" r="9" fill="#0a6471" />
      {/* menu lateral */}
      <rect x="10" y="48" width="112" height="266" fill="#ffffff" />
      <rect x="22" y="60" width="88" height="18" rx="6" fill="#041d3d" />
      {[88, 108, 128, 148, 176, 196, 216, 244, 264].map((y) => <rect key={y} x="26" y={y} width={y % 3 === 0 ? 70 : 58} height="8" rx="4" fill="#cbd5e1" />)}
      {/* cabeçalho da página */}
      <rect x="136" y="62" width="360" height="56" rx="12" fill="#050b16" />
      <rect x="150" y="76" width="110" height="10" rx="5" fill="#ffffff" opacity=".9" />
      <rect x="150" y="93" width="160" height="7" rx="3.5" fill="#67e8f9" opacity=".55" />
      <rect x="400" y="80" width="82" height="20" rx="8" fill="#ffffff" opacity=".18" />
      {/* indicadores */}
      {[136, 228, 320, 412].map((x) => (
        <g key={x}>
          <rect x={x} y="128" width="84" height="50" rx="10" fill="url(#tour-card)" stroke="#dce6ef" />
          <rect x={x + 10} y="140" width="40" height="6" rx="3" fill="#94a3b8" />
          <rect x={x + 10} y="153" width="56" height="12" rx="4" fill="#0a6471" />
        </g>
      ))}
      {/* ranking */}
      <rect x="136" y="188" width="360" height="116" rx="12" fill="#ffffff" stroke="#dce6ef" />
      {[0, 1, 2, 3].map((row) => (
        <g key={row}>
          <circle cx="160" cy={212 + row * 24} r="8" fill={["#f59e0b", "#94a3b8", "#c2763b", "#cbd5e1"][row]} />
          <rect x="176" y={208 + row * 24} width={150 - row * 22} height="8" rx="4" fill="#cbd5e1" />
          <rect x={420 - row * 16} y={207 + row * 24} width={58 + row * 16} height="10" rx="5" fill="#041d3d" opacity={0.85 - row * 0.15} />
        </g>
      ))}
      {/* setas e marcações */}
      <path d="M 66 152 C 70 120, 70 100, 66 84" stroke="#67e8f9" strokeWidth="2.5" fill="none" strokeDasharray="5 4" markerEnd="url(#tour-arrow)" />
      <Callout x={70} y={170} n={1} label="Menu" />
      <path d="M 452 130 C 470 100, 462 70, 454 44" stroke="#67e8f9" strokeWidth="2.5" fill="none" strokeDasharray="5 4" markerEnd="url(#tour-arrow)" />
      <Callout x={440} y={146} n={2} label="Avisos" />
      <path d="M 236 212 C 246 200, 256 192, 262 182" stroke="#67e8f9" strokeWidth="2.5" fill="none" strokeDasharray="5 4" markerEnd="url(#tour-arrow)" />
      <Callout x={232} y={228} n={3} label="Indicadores" />
      <path d="M 404 280 C 420 274, 428 268, 432 258" stroke="#67e8f9" strokeWidth="2.5" fill="none" strokeDasharray="5 4" markerEnd="url(#tour-arrow)" />
      <Callout x={380} y={294} n={4} label="Ranking" />
    </svg>
  );
}

function Callout({ x, y, n, label }: { x: number; y: number; n: number; label: string }) {
  const width = 44 + label.length * 9.6;
  return (
    <g style={{ filter: "drop-shadow(0 4px 8px rgba(0,0,0,.35))" }}>
      <rect x={x - width / 2} y={y - 15} width={width} height="30" rx="15" fill="#22d3ee" />
      <circle cx={x - width / 2 + 15} cy={y} r="11" fill="#050b16" />
      <text x={x - width / 2 + 15} y={y + 5} textAnchor="middle" fontSize="14" fontWeight="800" fill="#ffffff" fontFamily="system-ui, sans-serif">{n}</text>
      <text x={x - width / 2 + 32} y={y + 5.5} fontSize="15" fontWeight="800" fill="#050b16" fontFamily="system-ui, sans-serif">{label}</text>
    </g>
  );
}
