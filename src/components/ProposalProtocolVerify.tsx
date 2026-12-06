import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, FileSearch, Loader2, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatBrasilia } from "@/lib/esignCore";
import { PROPOSAL_AUTH_METHOD_LABEL } from "@/lib/proposalLinkLabels";

export type ProposalLinkVerification = { kind: "proposal_link"; protocol: string; submitted_at: string; pdf_sha256: string; seal_sha256: string; signature_level: "simple" | "advanced"; auth_method: string; events: number; chain_ok: boolean };

/** Confere uma proposta enviada por link pelo protocolo (PRP-...) ou pelo hash SHA-256 do PDF. Devolve só dados técnicos: nenhum nome, CPF ou imagem. */
export async function verifyProposalLink(codeOrHash: string): Promise<ProposalLinkVerification | null> {
  const { data, error } = await (supabase as any).rpc("proposal_link_verify", { _code_or_hash: codeOrHash });
  if (error) throw new Error(error.message);
  return (data ?? null) as ProposalLinkVerification | null;
}

/** Página de verificação de uma proposta enviada por link (rota /verificar/PRP-...). */
export function ProposalProtocolVerify({ code }: { code: string }) {
  const [data, setData] = useState<ProposalLinkVerification | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setData(undefined);
    setError(null);
    verifyProposalLink(code).then((value) => { if (!cancelled) setData(value); }).catch((failure: Error) => { if (!cancelled) { setError(failure.message); setData(null); } });
    return () => { cancelled = true; };
  }, [code]);

  return (
    <main className="min-h-dvh bg-[#f6f5f3] text-foreground">
      <header className="bg-zinc-950"><div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3"><img src="/eleve-logo.png" alt="ELEVE Gestão Imobiliária" className="h-8 w-auto" /><Link to="/verificar/$code" params={{ code: "novo" }} className="text-xs font-semibold text-white/70 underline">Verificar outro documento</Link></div></header>
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
        {data === undefined ? <div className="grid min-h-40 place-items-center"><Loader2 className="size-6 animate-spin text-orange-500" /></div> : null}
        {data === null ? (
          <section className="rounded-3xl border bg-card p-6 text-center"><FileSearch className="mx-auto size-9 text-zinc-400" />
            <h1 className="mt-3 text-lg font-bold">{error ? "Não foi possível consultar agora" : "Protocolo não encontrado"}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{error ?? "Confira o protocolo impresso no comprovante da proposta (formato PRP-AAMMDD-XXXXXX)."}</p>
          </section>
        ) : null}
        {data ? (
          <section className="relative overflow-hidden rounded-[2rem] bg-[#050b16] p-6 text-white shadow-[0_28px_70px_-40px_rgba(0,0,0,.7)] sm:p-8" data-testid="proposal-verification">
            <div className="flex items-start gap-4">
              <span className={`grid size-16 shrink-0 place-items-center rounded-2xl ring-1 ${data.chain_ok ? "bg-emerald-500/15 text-emerald-400 ring-emerald-400/40" : "bg-rose-500/15 text-rose-400 ring-rose-400/40"}`}>{data.chain_ok ? <BadgeCheck className="size-9" /> : <ShieldAlert className="size-9" />}</span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-orange-300">Proposta enviada por link</p>
                <h1 className="mt-1 text-2xl font-black tracking-[-0.03em]">{data.chain_ok ? "Registro autêntico e íntegro" : "Atenção: trilha alterada"}</h1>
                <p className="mt-2 font-mono text-sm text-white/85">{data.protocol}</p>
              </div>
            </div>
            <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
              <div><dt className="text-[10px] font-black uppercase tracking-widest text-orange-200">Enviada em</dt><dd className="mt-0.5">{formatBrasilia(data.submitted_at)}</dd></div>
              <div><dt className="text-[10px] font-black uppercase tracking-widest text-orange-200">Nível</dt><dd className="mt-0.5">Autenticada</dd></div>
              <div className="sm:col-span-2"><dt className="text-[10px] font-black uppercase tracking-widest text-orange-200">Autenticação</dt><dd className="mt-0.5">{PROPOSAL_AUTH_METHOD_LABEL[data.auth_method] ?? data.auth_method}</dd></div>
              <div className="sm:col-span-2"><dt className="text-[10px] font-black uppercase tracking-widest text-orange-200">SHA-256 do PDF final</dt><dd className="mt-0.5 break-all font-mono text-[11px]">{data.pdf_sha256}</dd></div>
              <div className="sm:col-span-2"><dt className="text-[10px] font-black uppercase tracking-widest text-orange-200">Lacre da proposta (antes do comprovante)</dt><dd className="mt-0.5 break-all font-mono text-[11px]">{data.seal_sha256}</dd></div>
              <div><dt className="text-[10px] font-black uppercase tracking-widest text-orange-200">Eventos na trilha</dt><dd className="mt-0.5">{data.events}, {data.chain_ok ? "encadeados por hash e conferidos" : "com quebra na cadeia"}</dd></div>
            </dl>
          </section>
        ) : null}
      </div>
    </main>
  );
}
