import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, CheckCircle2, FileSearch, Loader2, Search, ShieldAlert, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProposalProtocolVerify, verifyProposalLink } from "@/components/ProposalProtocolVerify";
import { Input } from "@/components/ui/input";
import { verifyDocument, verifyDocumentHash, type HashVerification, type Verification } from "@/lib/esign";
import { DOC_STATUS_LABEL, SIGNATURE_LEVEL_INFO, SIGNATURE_NOT_QUALIFIED, SIGNER_STATUS_LABEL, authEvidenceLabels, formatBrasilia, parseSha256, roleLabel, sha256Hex } from "@/lib/esignCore";

export const Route = createFileRoute("/verificar/$code")({
  head: () => ({ meta: [{ title: "Verificar documento assinado | ELEVE Gestão Imobiliária" }, { name: "robots", content: "noindex" }] }),
  component: VerifyRouter,
});

/** Protocolo de proposta enviada por link (PRP-...) tem página própria; o resto segue o fluxo do assinador. */
function VerifyRouter() {
  const { code } = Route.useParams();
  return /^PRP-/i.test(code) ? <ProposalProtocolVerify code={code.toUpperCase()} /> : <VerifyPage />;
}

function VerifyPage() {
  const { code } = Route.useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<Verification | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState(code === "novo" ? "" : code);
  const [fileResult, setFileResult] = useState<{ name: string; hash: string; match: "original" | "final" | null } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [typedHash, setTypedHash] = useState("");
  const [hashResult, setHashResult] = useState<{ hash: string; found: HashVerification | null; name?: string } | null>(null);
  const [hashError, setHashError] = useState<string | null>(null);
  const [hashBusy, setHashBusy] = useState(false);

  async function lookupHash(hash: string, name?: string) {
    setHashBusy(true);
    setHashError(null);
    try {
      const found = await verifyDocumentHash(hash);
      if (!found) {
        // Não é um PDF do assinador: pode ser o PDF final de uma proposta enviada por link.
        const proposal = await verifyProposalLink(hash).catch(() => null);
        if (proposal) { void navigate({ to: "/verificar/$code", params: { code: proposal.protocol } }); return; }
      }
      setHashResult({ hash, found, name });
    } catch (failure) {
      setHashError(failure instanceof Error ? failure.message : "Não foi possível consultar.");
    } finally {
      setHashBusy(false);
    }
  }

  useEffect(() => {
    if (code === "novo") { setData(null); return; }
    let cancelled = false;
    setData(undefined);
    verifyDocument(code).then((value) => { if (!cancelled) setData(value); }).catch((failure: Error) => { if (!cancelled) { setError(failure.message); setData(null); } });
    return () => { cancelled = true; };
  }, [code]);

  async function checkFile(file: File) {
    const hash = await sha256Hex(new Uint8Array(await file.arrayBuffer()));
    if (!data) { await lookupHash(hash, file.name); return; }
    setFileResult({ name: file.name, hash, match: hash === data.final_sha256 ? "final" : hash === data.original_sha256 ? "original" : null });
  }

  return (
    <main className="min-h-dvh bg-[#f6f5f3] text-foreground">
      <header className="bg-zinc-950"><div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3"><img src="/eleve-logo.png" alt="ELEVE Gestão Imobiliária" className="h-9 w-auto shrink-0" /><span className="hidden min-w-0 text-right text-[11px] font-semibold uppercase tracking-[0.18em] text-orange-400 sm:block">Verificação de documento</span></div><div className="h-0.5 bg-gradient-to-r from-orange-500 via-orange-300 to-transparent" /></header>
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); if (typed.trim()) void navigate({ to: "/verificar/$code", params: { code: typed.trim().toUpperCase() } }); }}>
          <Input value={typed} onChange={(event) => setTyped(event.target.value.toUpperCase())} placeholder="Código de verificação (ex.: ABCD-1234-EF56)" className="bg-card font-mono" aria-label="Código de verificação" />
          <Button type="submit" className="bg-black"><Search className="size-4" /> Verificar</Button>
        </form>

        {data === null && code === "novo" ? (
          <section className="rounded-3xl border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="flex items-center gap-2 text-base font-bold"><FileSearch className="size-5 text-orange-500" /> Conferir pelo PDF ou pelo hash</h2>
            <p className="mt-1 text-sm text-muted-foreground">Não tem o código? Escolha o PDF (ele não sai do seu aparelho; só o SHA-256 é calculado aqui) ou cole o hash SHA-256. Mostramos apenas se ele pertence a um documento registrado, sem nomes nem CPF.</p>
            <input ref={fileInput} type="file" accept="application/pdf" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void checkFile(file); }} />
            <button type="button" onClick={() => fileInput.current?.click()} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border bg-muted/40 px-4 py-5 text-sm font-semibold text-muted-foreground transition hover:border-orange-400">
              <FileSearch className="size-5 text-orange-500" /> Escolher o PDF para conferir
            </button>
            <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); const parsed = parseSha256(typedHash); if (!parsed) { setHashError("O hash SHA-256 tem 64 caracteres, de 0 a 9 e de a a f."); return; } void lookupHash(parsed); }}>
              <Input value={typedHash} onChange={(event) => setTypedHash(event.target.value)} placeholder="Cole aqui o SHA-256 (64 caracteres)" className="bg-card font-mono text-xs" aria-label="Hash SHA-256" />
              <Button type="submit" variant="outline" disabled={hashBusy}>{hashBusy ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Conferir hash</Button>
            </form>
            {hashError ? <p role="alert" className="mt-3 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-100">{hashError}</p> : null}
            {hashResult ? (
              <div role="status" className={`mt-3 rounded-2xl border p-4 text-sm ${hashResult.found ? "border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-100" : "border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-100"}`}>
                {hashResult.found ? (
                  <>
                    <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="size-5" /> {hashResult.found.match === "final" ? "Este é o PDF final assinado." : "Este é o documento original, lacrado antes das assinaturas."}</p>
                    <p className="mt-1">{hashResult.found.title} · {DOC_STATUS_LABEL[hashResult.found.status]} · {hashResult.found.signers_signed} de {hashResult.found.signers_total} assinatura(s){hashResult.found.signature_level ? ` · ${SIGNATURE_LEVEL_INFO[hashResult.found.signature_level].label}` : ""}</p>
                    <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void navigate({ to: "/verificar/$code", params: { code: hashResult.found!.verification_code } })}>Ver a verificação completa</Button>
                  </>
                ) : <p className="flex items-center gap-2 font-bold"><XCircle className="size-5" /> Nenhum documento registrado tem esta impressão digital. O arquivo pode ter sido alterado ou não ter sido assinado aqui.</p>}
                <p className="mt-2 break-all font-mono text-[11px]">{hashResult.name ? `${hashResult.name} · ` : ""}{hashResult.hash}</p>
              </div>
            ) : null}
          </section>
        ) : null}

        {data === undefined ? <div className="grid min-h-40 place-items-center"><Loader2 className="size-6 animate-spin text-orange-500" /></div> : null}
        {data === null ? <section className="rounded-3xl border bg-card p-6 text-center"><FileSearch className="mx-auto size-9 text-zinc-400" /><h1 className="mt-3 text-lg font-bold">{error ? "Não foi possível consultar" : code === "novo" ? "Informe o código do documento" : "Documento não encontrado"}</h1><p className="mt-1 text-sm text-zinc-600">{error ?? "O código fica no rodapé de cada página e no certificado do PDF assinado."}</p></section> : null}

        {data ? (() => {
          const signedCount = data.signers.filter((signer) => signer.status === "signed").length;
          const requiredCount = data.signers.filter((signer) => signer.kind !== "cc").length;
          const authentic = data.status === "completed" && data.chain_ok;
          const bad = !data.chain_ok || data.status === "cancelled" || data.status === "refused";
          const initials = (name: string) => name.split(/\s+/).filter((word) => word.length > 1).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("") || "?";
          return (
          <>
            <section className="relative overflow-hidden rounded-[2rem] bg-[#050b16] p-6 text-white shadow-[0_28px_70px_-40px_rgba(0,0,0,.7)] sm:p-8">
              <div className={`pointer-events-none absolute -right-16 -top-20 size-64 rounded-full blur-3xl ${authentic ? "bg-emerald-500/25" : bad ? "bg-rose-500/25" : "bg-orange-500/25"}`} />
              <div className="relative flex items-start gap-4">
                <span className={`grid size-16 shrink-0 place-items-center rounded-2xl ring-1 ${authentic ? "bg-emerald-500/15 text-emerald-400 ring-emerald-400/40" : bad ? "bg-rose-500/15 text-rose-400 ring-rose-400/40" : "bg-amber-500/15 text-amber-300 ring-amber-300/40"}`}>
                  {authentic ? <BadgeCheck className="size-9" /> : bad ? <XCircle className="size-9" /> : <ShieldAlert className="size-9" />}
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-orange-300">{DOC_STATUS_LABEL[data.status]}</p>
                  <h1 className="mt-1 text-2xl font-black tracking-[-0.03em] sm:text-3xl">{authentic ? "Documento autêntico e íntegro" : !data.chain_ok ? "Atenção: trilha alterada" : data.status === "cancelled" ? "Documento cancelado" : data.status === "refused" ? "Documento recusado" : "Assinatura em andamento"}</h1>
                  <p className="mt-2 text-sm font-semibold text-white/85">{data.title}</p>
                  <p className="mt-1 text-xs text-white/55">Criado em {formatBrasilia(data.created_at)}{data.completed_at ? ` · concluído em ${formatBrasilia(data.completed_at)}` : ""}</p>
                  <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 font-mono text-xs tracking-wider text-orange-200">{data.verification_code}</p>
                  {data.status === "completed" && data.signature_level ? (
                    <p className="mt-3 max-w-xl text-xs leading-relaxed text-white/70"><strong className="text-white">{SIGNATURE_LEVEL_INFO[data.signature_level].label}.</strong> {SIGNATURE_LEVEL_INFO[data.signature_level].caption}</p>
                  ) : null}
                </div>
              </div>
              <dl className="relative mt-6 grid grid-cols-3 gap-2 text-center sm:gap-3">
                {([["Assinaturas", `${signedCount}/${requiredCount || data.signers.length}`], ["Eventos auditados", String(data.events)], ["Trilha encadeada", data.chain_ok ? "Íntegra" : "Alterada"]] as const).map(([label, value]) => (
                  <div key={label} className="rounded-2xl border border-white/10 bg-white/[0.05] px-2 py-3"><dd className="text-xl font-black tabular-nums sm:text-2xl">{value}</dd><dt className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/50">{label}</dt></div>
                ))}
              </dl>
            </section>

            <section className="rounded-3xl border bg-card p-5 shadow-sm sm:p-6">
              <h2 className="text-sm font-black uppercase tracking-[0.14em]">Quem participou</h2>
              <ul className="mt-4 space-y-2.5">
                {data.signers.map((signer, index) => {
                  const done = signer.status === "signed";
                  const refused = signer.status === "refused";
                  return (
                    <li key={index} className="rounded-2xl border bg-zinc-50/60 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-black text-white ${done ? "bg-emerald-600" : refused ? "bg-rose-600" : "bg-zinc-400"}`}>{initials(signer.name)}</span>
                        <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{signer.name}</strong><span className="text-xs text-zinc-500">{roleLabel(signer.role)} · CPF {signer.cpf_masked}</span></span>
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${done ? "bg-emerald-100 text-emerald-800" : refused ? "bg-rose-100 text-rose-800" : "bg-zinc-200 text-zinc-600"}`}>{signer.kind === "cc" ? "Recebe cópia" : SIGNER_STATUS_LABEL[signer.status]}</span>
                      </div>
                      {signer.signed_at ? <p className="mt-2 text-xs text-zinc-600">Em {formatBrasilia(signer.signed_at)} (Brasília) · {authEvidenceLabels({ selfie: signer.selfie, document: signer.document_photo, geo: signer.geo })}</p> : null}
                      {signer.proof ? <p className="mt-1 break-all font-mono text-[10px] text-zinc-400">prova {signer.proof}</p> : null}
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="rounded-3xl border bg-card p-5 shadow-sm sm:p-6">
              <h2 className="flex items-center gap-2 text-base font-bold"><FileSearch className="size-5 text-orange-500" /> Conferir um arquivo</h2>
              <p className="mt-1 text-sm text-zinc-600">Escolha o PDF que você recebeu. O arquivo não sai do seu aparelho: só a impressão digital (SHA-256) é calculada aqui e comparada com a registrada.</p>
              <input ref={fileInput} type="file" accept="application/pdf" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void checkFile(file); }} />
              <button type="button" onClick={() => fileInput.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files?.[0]; if (file) void checkFile(file); }} className="mt-4 flex w-full flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-zinc-300 bg-zinc-50 px-4 py-6 text-sm font-semibold text-zinc-600 transition hover:border-orange-400 hover:bg-orange-50/50">
                <FileSearch className="size-6 text-orange-500" /> Clique ou arraste o PDF aqui
              </button>
              {fileResult ? (
                <div className={`mt-3 rounded-2xl border p-4 text-sm ${fileResult.match ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-300 bg-rose-50 text-rose-900"}`}>
                  <p className="flex items-center gap-2 font-bold">{fileResult.match ? <CheckCircle2 className="size-5" /> : <XCircle className="size-5" />}{fileResult.match === "final" ? "Confere com o PDF final assinado." : fileResult.match === "original" ? "Confere com o documento original lacrado (antes das assinaturas)." : "Este arquivo NÃO confere com o registrado. Pode ter sido alterado."}</p>
                  <p className="mt-1 break-all font-mono text-[11px]">{fileResult.name} · {fileResult.hash}</p>
                </div>
              ) : null}
              <dl className="mt-5 space-y-3 rounded-2xl bg-zinc-950 p-4 text-[11px]">
                <div><dt className="font-bold uppercase tracking-wider text-orange-400">SHA-256 do original</dt><dd className="mt-0.5 break-all font-mono text-zinc-300">{data.original_sha256}</dd></div>
                {data.final_sha256 ? <div><dt className="font-bold uppercase tracking-wider text-orange-400">SHA-256 do PDF final</dt><dd className="mt-0.5 break-all font-mono text-zinc-300">{data.final_sha256}</dd></div> : null}
              </dl>
            </section>
          </>
          );
        })() : null}
        <p className="pb-6 text-center text-[11px] text-zinc-500">ELEVE Gestão Imobiliária · CRECI 00000-J · Assinatura eletrônica (Lei 14.063/2020). {SIGNATURE_NOT_QUALIFIED}</p>
      </div>
    </main>
  );
}
