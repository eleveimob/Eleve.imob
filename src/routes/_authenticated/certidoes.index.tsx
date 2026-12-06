import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ChevronRight, Plus, Search, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { DossierFormDialog, sourceLabel, type ImportSource } from "@/components/certificates/CertificateDialogs";
import { ACCENT_INK } from "@/components/certificates/CertificateStatus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { attentionSummary, countStatuses, filterDossiers, sortDossiers } from "@/lib/certificateBoard";
import { dateBR } from "@/lib/format";
import { useCurrentAccess } from "@/lib/management";
import { useProposals } from "@/lib/proposals";
import { useBrokers, useSales } from "@/lib/queries";
import { useCreateDossier, useDossiers } from "@/lib/certificates";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/certidoes/")({
  head: () => ({ meta: [{ title: "Certidões | ELEVE Gestão Imobiliária" }] }),
  component: CertificatesPage,
});

const HOW_IT_WORKS = [
  ["Crie o dossiê", "Cadastre o imóvel e quem vende e compra. Pode importar de uma venda, proposta ou do contrato."],
  ["Emita as certidões", "O sistema emite as que consegue. As outras abrem no portal oficial, com os dados prontos para copiar e um passo a passo."],
  ["Guarde e acompanhe", "O PDF fica no dossiê com o nome certo, o sistema marca o que está vencendo e gera o ZIP para o cartório."],
] as const;

function HowItWorks({ className }: { className?: string }) {
  return (
    <ol className={cn("grid gap-5 sm:grid-cols-3", className)}>
      {HOW_IT_WORKS.map(([title, text], index) => (
        <li key={title} className="flex gap-3">
          <span aria-hidden className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-xs font-semibold", ACCENT_INK)}>{index + 1}</span>
          <div><p className="text-sm font-semibold">{title}</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{text}</p></div>
        </li>
      ))}
    </ol>
  );
}

function CertificatesPage() {
  const navigate = useNavigate();
  const [term, setTerm] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [onlyAttention, setOnlyAttention] = useState(false);
  const access = useCurrentAccess();
  const isManager = access.data?.isManager ?? false;
  const ownBrokerId = access.data?.brokerId ?? null;
  const brokers = useBrokers();
  const dossiers = useDossiers();
  const create = useCreateDossier();
  const sales = useSales();
  const proposals = useProposals(new Date().getFullYear(), null);

  const brokerName = (id: string | null) => brokers.data?.find((b) => b.id === id)?.name ?? "—";
  const attentionCount = useMemo(() => (dossiers.data ?? []).filter(({ items }) => countStatuses(items).attention > 0).length, [dossiers.data]);
  const rows = useMemo(() => sortDossiers(filterDossiers(dossiers.data ?? [], term, onlyAttention)), [dossiers.data, term, onlyAttention]);
  const total = dossiers.data?.length ?? 0;

  // Vendas e propostas recentes que o usuário enxerga, para importar o imóvel e as partes.
  const sources = useMemo<ImportSource[]>(() => {
    const own = (brokerId: string) => isManager || brokerId === ownBrokerId;
    const fromSales = (sales.data ?? []).filter((s) => own(s.broker_id) && s.status !== "cancelled").slice(0, 60).map((s) => ({
      id: s.id, kind: "sale" as const, label: sourceLabel("sale", s.property_code, s.sale_date, s.buyer_name ?? null),
      property_code: s.property_code, property_address: s.property_address ?? null, seller_name: s.seller_name ?? null, buyer_name: s.buyer_name ?? null, broker_id: s.broker_id,
    }));
    const fromProposals = (proposals.data ?? []).filter((p) => own(p.broker_id)).slice(0, 60).map((p) => ({
      id: p.id, kind: "proposal" as const, label: sourceLabel("proposal", p.property_code, p.proposal_date, p.buyer_name),
      property_code: p.property_code, property_address: p.property_address, seller_name: p.seller_name, buyer_name: p.buyer_name, broker_id: p.broker_id,
    }));
    return [...fromProposals, ...fromSales];
  }, [sales.data, proposals.data, isManager, ownBrokerId]);

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-xl">
          <p className={cn("text-xs font-semibold uppercase tracking-[0.16em]", ACCENT_INK)}>Documentação</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Certidões</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Um dossiê por negociação, com as certidões do imóvel e de cada pessoa.</p>
        </div>
        {isManager || ownBrokerId ? (
          <Button onClick={() => setFormOpen(true)} className="h-11 shrink-0 border-accent bg-accent px-5 text-accent-foreground hover:bg-accent/90"><Plus />Novo dossiê</Button>
        ) : null}
      </header>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Buscar dossiês" placeholder="Buscar por imóvel, matrícula ou endereço" className="h-11 pl-10" />
        </div>
        {attentionCount || onlyAttention ? (
          <Button type="button" variant={onlyAttention ? "default" : "outline"} aria-pressed={onlyAttention} className="h-11 px-4" onClick={() => setOnlyAttention((v) => !v)}>
            <TriangleAlert />Pedem atenção ({attentionCount})
          </Button>
        ) : null}
      </div>

      {dossiers.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Carregando os dossiês">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>
      ) : dossiers.isError ? (
        <div role="alert" className="rounded-2xl border border-border bg-card p-10 text-center">
          <p className="text-base font-semibold">Não foi possível carregar os dossiês</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Se a página de Certidões é nova, o banco pode ainda não ter sido atualizado.</p>
          <Button className="mt-5 h-11" onClick={() => void dossiers.refetch()}>Tentar de novo</Button>
        </div>
      ) : rows.length ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {rows.map(({ dossier, items }) => {
            const counts = countStatuses(items);
            const summary = attentionSummary(counts);
            return (
              <li key={dossier.id}>
                <Link to="/certidoes/$dossierId" params={{ dossierId: dossier.id }} className="group flex h-full min-h-36 flex-col rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-6">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-base font-semibold leading-snug">{dossier.title}</p>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{[dossier.registry_number ? `Matrícula ${dossier.registry_number}` : null, isManager ? brokerName(dossier.broker_id) : null, dateBR(dossier.created_at.slice(0, 10))].filter(Boolean).join(" · ")}</p>
                    </div>
                    <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
                  </div>
                  <div className="mt-auto pt-5">
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <span className="text-muted-foreground"><strong className="num text-sm font-semibold text-foreground">{counts.ready}</strong> de {counts.total} prontas</span>
                      {summary ? <span className={cn("text-right", counts.expired ? "text-destructive" : "text-muted-foreground")}>{summary}</span> : null}
                    </div>
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={counts.percent} aria-label="Certidões prontas"><div className="h-full rounded-full bg-accent" style={{ width: `${counts.percent}%` }} /></div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : total ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center">
          <p className="text-base font-semibold">Nenhum dossiê encontrado</p>
          <p className="mt-1 text-sm text-muted-foreground">Mude a busca{onlyAttention ? " ou tire o filtro de atenção" : ""}.</p>
          {term || onlyAttention ? <Button variant="ghost" className="mt-4 h-11" onClick={() => { setTerm(""); setOnlyAttention(false); }}>Limpar filtros</Button> : null}
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card p-8 sm:p-12">
          <p className="text-center text-base font-semibold">Nenhum dossiê ainda</p>
          <p className="mx-auto mt-1 max-w-md text-center text-sm text-muted-foreground">Crie o primeiro com “Novo dossiê”. Dá para importar o imóvel e as partes de uma venda ou proposta, ou ler o contrato.</p>
          <HowItWorks className="mt-8" />
        </div>
      )}

      {total ? (
        <details className="group rounded-2xl border border-border bg-card px-5 py-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium [&::-webkit-details-marker]:hidden">Como funciona<ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none" /></summary>
          <HowItWorks className="pb-5 pt-2" />
        </details>
      ) : null}

      <DossierFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        dossier={null}
        brokers={(brokers.data ?? []).map((b) => ({ id: b.id, name: b.name }))}
        isManager={isManager}
        ownBrokerId={ownBrokerId}
        sources={sources}
        saving={create.isPending}
        onSubmit={(dossier, parties) => create.mutate({ dossier, parties }, {
          onSuccess: (id) => { setFormOpen(false); toast.success("Dossiê criado."); void navigate({ to: "/certidoes/$dossierId", params: { dossierId: id } }); },
          onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível criar o dossiê."),
        })}
      />
    </div>
  );
}
