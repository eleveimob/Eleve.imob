import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

type LegalDocument = "privacy" | "terms";

export function PublicLegalLayout({
  document,
  title,
  summary,
  updatedAt = "31 de outubro de 2026",
  children,
}: {
  document: LegalDocument;
  title: string;
  summary: string;
  updatedAt?: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-[#f8f8f7] text-zinc-900">
      <div className="h-1 bg-orange-500" aria-hidden="true" />
      <header className="border-b border-zinc-800 bg-[#050b16] text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <Link to="/auth" className="inline-flex items-center gap-3 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-orange-500" aria-label="ELEVE — voltar para o login">
            <img src="/eleve-login-logo.png" alt="ELEVE Gestão Imobiliária" className="h-auto w-36 sm:w-44" />
          </Link>
          <Link to="/auth" className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-white/70 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Voltar ao login
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        <div className="mb-8 max-w-3xl">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-orange-800">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Documento público da ELEVE
          </div>
          <h1 className="text-3xl font-semibold leading-tight tracking-[-0.045em] text-zinc-950 sm:text-5xl">{title}</h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-zinc-600">{summary}</p>
          <p className="mt-4 text-xs text-zinc-500">Última atualização: {updatedAt}</p>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_220px] lg:gap-8">
          <article className="space-y-8 rounded-[24px] border border-zinc-200 bg-card px-5 py-7 shadow-[0_18px_60px_-50px_rgba(0,0,0,.25)] sm:px-9 sm:py-10 [&_a]:font-medium [&_a]:text-orange-800 [&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-orange-700 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight [&_h2]:text-zinc-950 [&_li]:mb-2 [&_li]:pl-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:leading-7 [&_ul]:list-disc [&_ul]:pl-5">
            {children}
          </article>

          <aside className="rounded-[20px] border border-zinc-200 bg-card p-5 text-sm lg:sticky lg:top-6">
            <p className="mb-4 text-[11px] font-bold uppercase tracking-[0.15em] text-zinc-500">Documentos legais</p>
            <nav aria-label="Navegação dos documentos legais" className="space-y-1">
              <Link to="/politica-de-privacidade" aria-current={document === "privacy" ? "page" : undefined} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-3 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500 ${document === "privacy" ? "bg-zinc-950 font-semibold text-white" : "text-zinc-700 hover:bg-zinc-100"}`}>
                Política de Privacidade
                {document !== "privacy" ? <ArrowUpRight className="size-4" aria-hidden="true" /> : null}
              </Link>
              <Link to="/termos-de-servico" aria-current={document === "terms" ? "page" : undefined} className={`flex items-center justify-between gap-2 rounded-lg px-3 py-3 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500 ${document === "terms" ? "bg-zinc-950 font-semibold text-white" : "text-zinc-700 hover:bg-zinc-100"}`}>
                Termos de Serviço
                {document !== "terms" ? <ArrowUpRight className="size-4" aria-hidden="true" /> : null}
              </Link>
            </nav>
            <p className="mt-5 border-t border-zinc-100 pt-4 text-xs leading-5 text-zinc-500">
              Conteúdo disponível sem login. Em caso de dúvidas, entre em contato com a ELEVE.
            </p>
          </aside>
        </div>
        <p className="mt-9 text-center text-xs text-zinc-500">© 2026 ELEVE Gestão Imobiliária</p>
      </div>
    </main>
  );
}
