import { Link, createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Download, FileDown, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { AccountLinkingPanel } from "@/components/AccountLinkingPanel";
import { BrokerFormDialog } from "@/components/BrokerFormDialog";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import type * as LazyModule_brokerBusinessCardPdf from "@/lib/brokerBusinessCardPdf";
import { brl } from "@/lib/format";
import { useBrokers, useDeleteBroker, useSales } from "@/lib/queries";
import { saleShareForBroker, saleValueForBroker, type Broker } from "@/lib/ranking";
import type * as LazyModule_teamDirectoryPdf from "@/lib/teamDirectoryPdf";

// Geradores de PDF carregados só no clique (o jsPDF não pesa na abertura da página).
const exportBrokerBusinessCardPdf = (...args: Parameters<typeof LazyModule_brokerBusinessCardPdf.exportBrokerBusinessCardPdf>) => import("@/lib/brokerBusinessCardPdf").then((module) => module.exportBrokerBusinessCardPdf(...args));
const exportTeamDirectoryPdf = (...args: Parameters<typeof LazyModule_teamDirectoryPdf.exportTeamDirectoryPdf>) => import("@/lib/teamDirectoryPdf").then((module) => module.exportTeamDirectoryPdf(...args));

export const Route = createFileRoute("/_authenticated/corretores/")({
  head: () => ({
    meta: [
      { title: "Corretores | ELEVE Gestão Imobiliária" },
      { name: "description", content: "Cadastro de corretores da imobiliária com foto, contato e histórico de vendas." },
      { property: "og:title", content: "Corretores | ELEVE" },
      { property: "og:description", content: "Cadastro de corretores da imobiliária com foto e contato." },
    ],
  }),
  component: BrokersPage,
});

const BROKER_CARD_THEMES = [
  "from-white via-[#fffaf5] to-[#ffead6]",
  "from-white via-[#fffaf5] to-[#ffead6]",
  "from-white via-[#fffaf5] to-[#ffead6]",
  "from-white via-[#fffaf5] to-[#ffead6]",
] as const;

function BrokersPage() {
  const [term, setTerm] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Broker | null>(null);
  const [toDelete, setToDelete] = useState<Broker | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingCardId, setExportingCardId] = useState<string | null>(null);

  const brokers = useBrokers();
  const sales = useSales();
  const remove = useDeleteBroker();

  const rows = useMemo(() => {
    const q = term.trim().toLowerCase();
    return (brokers.data ?? []).filter((b) => !q || b.name.toLowerCase().includes(q));
  }, [brokers.data, term]);

  const statsOf = (id: string) => {
    const own = (sales.data ?? []).filter((s) => saleShareForBroker(s, id) > 0);
    const signed = own.filter((s) => s.status === "signed");
    return { total: own.length, signed: signed.length, vgv: signed.reduce((a, s) => a + saleValueForBroker(s, id), 0) };
  };

  const deleteStats = toDelete ? statsOf(toDelete.id) : null;

  async function exportTeamPdf() {
    if (!(brokers.data ?? []).length) {
      toast.error("Não há corretores cadastrados para exportar.");
      return;
    }

    setExportingPdf(true);
    try {
      await exportTeamDirectoryPdf(brokers.data ?? []);
      toast.success("PDF confidencial da equipe gerado com sucesso.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o PDF da equipe.");
    } finally {
      setExportingPdf(false);
    }
  }

  async function exportBusinessCard(broker: Broker) {
    if (exportingCardId) return;
    setExportingCardId(broker.id);
    try {
      await exportBrokerBusinessCardPdf(broker);
      toast.success(`Cartão de visita de ${broker.name} gerado com sucesso.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o cartão de visita.");
    } finally {
      setExportingCardId(null);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-accent">Equipe</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">Corretores</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{rows.length} corretor(es) cadastrado(s).</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={exportingPdf || brokers.isLoading || !(brokers.data ?? []).length}
            onClick={() => void exportTeamPdf()}
            className="rounded-xl border-black/12 bg-card text-foreground shadow-[0_10px_28px_-22px_rgba(4,29,61,.7)] hover:bg-black hover:text-white"
          >
            {exportingPdf ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
            {exportingPdf ? "Gerando PDF..." : "Exportar dados em PDF"}
          </Button>
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="size-4" />
            Novo corretor
          </Button>
        </div>
      </header>

      <AccountLinkingPanel brokers={brokers.data ?? []} />

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Buscar corretor"
          className="h-10 rounded-xl pl-9"
        />
      </div>

      {brokers.isLoading ? (
        <div className="surface flex items-center justify-center p-16">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : rows.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {rows.map((broker, index) => {
            const st = statsOf(broker.id);
            const theme = BROKER_CARD_THEMES[index % BROKER_CARD_THEMES.length];
            const exportingCard = exportingCardId === broker.id;
            return (
              <div
                key={broker.id}
                className={`group relative overflow-hidden rounded-2xl border border-black/[0.09] bg-gradient-to-br ${theme} p-4 shadow-[0_16px_34px_-28px_rgba(4,29,61,.5)] transition-all duration-300 hover:-translate-y-0.5 hover:border-orange-400/30 hover:shadow-[0_22px_44px_-30px_rgba(4,29,61,.48)]`}
              >
                <div className="pointer-events-none absolute -right-8 -top-10 size-28 rounded-full bg-orange-200/25 blur-2xl transition-opacity duration-300 group-hover:opacity-90" />
                <div className="pointer-events-none absolute -bottom-12 -left-8 size-24 rounded-full bg-orange-300/10 blur-2xl" />

                <div className="relative z-10 flex min-w-0 items-center gap-3">
                  <BrokerAvatar
                    name={broker.name}
                    photoUrl={broker.photo_url}
                    className="size-10 shrink-0 ring-2 ring-white/90 shadow-[0_8px_20px_-14px_rgba(4,29,61,.7)]"
                  />

                  <div className="min-w-0 flex-1">
                    <Link
                      to="/corretores/$brokerId"
                      params={{ brokerId: broker.id }}
                      className="block truncate text-[15px] font-bold tracking-[-0.015em] text-foreground transition-colors hover:text-orange-700"
                    >
                      {broker.name}
                    </Link>
                    <p className="mt-0.5 truncate text-[11px] text-[#777777]">
                      {broker.email || "Dados disponíveis no cadastro privado"}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={Boolean(exportingCardId)}
                      aria-label={`Baixar cartão de visita de ${broker.name}`}
                      title="Baixar cartão de visita"
                      className="size-8 rounded-lg border border-orange-200/70 bg-white/55 text-orange-700 shadow-sm backdrop-blur-sm hover:bg-orange-50 hover:text-orange-700 disabled:opacity-55"
                      onClick={() => void exportBusinessCard(broker)}
                    >
                      {exportingCard ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Editar ${broker.name}`}
                      title="Editar corretor"
                      className="size-8 rounded-lg border border-white/60 bg-white/45 text-[#666666] shadow-sm backdrop-blur-sm hover:bg-white/85 hover:text-foreground"
                      onClick={() => {
                        setEditing(broker);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Excluir ${broker.name}`}
                      title="Excluir corretor"
                      className="size-8 rounded-lg border border-white/60 bg-white/45 text-[#8794a4] shadow-sm backdrop-blur-sm hover:bg-rose-50/90 hover:text-destructive"
                      onClick={() => setToDelete(broker)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="relative z-10 mt-3 grid grid-cols-[0.8fr_0.8fr_1.4fr] divide-x divide-black/[0.08] rounded-xl border border-white/75 bg-white/65 px-1 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,.9)] backdrop-blur-md">
                  <div className="min-w-0 px-2 text-center">
                    <p className="num text-base font-black leading-none text-foreground">{st.signed}</p>
                    <p className="mt-1.5 text-[8px] font-bold uppercase tracking-[0.11em] text-[#7c8999]">Assinadas</p>
                  </div>
                  <div className="min-w-0 px-2 text-center">
                    <p className="num text-base font-black leading-none text-foreground">{st.total}</p>
                    <p className="mt-1.5 text-[8px] font-bold uppercase tracking-[0.11em] text-[#7c8999]">Total</p>
                  </div>
                  <div className="min-w-0 px-2 text-center">
                    <p className="num truncate text-[13px] font-black leading-none text-orange-700" title={brl(st.vgv)}>{brl(st.vgv)}</p>
                    <p className="mt-1.5 text-[8px] font-bold uppercase tracking-[0.11em] text-[#7c8999]">VGV</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="surface p-14 text-center">
          <p className="text-sm font-medium">Nenhum corretor cadastrado</p>
          <p className="mt-1 text-sm text-muted-foreground">Cadastre a equipe para começar a montar o ranking.</p>
        </div>
      )}

      <BrokerFormDialog open={formOpen} onOpenChange={setFormOpen} broker={editing} />

      <AlertDialog open={!!toDelete} onOpenChange={(v) => !v && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {toDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteStats?.total
                ? `Este corretor possui ${deleteStats.total} venda(s) registrada(s). Elas serão excluídas junto (com os pagamentos dessas vendas), assim como as captações e propostas dele, e os rankings dos meses afetados serão recalculados. Onde ele era só parceiro de Fifty, o registro fica com o outro corretor.`
                : "O corretor será removido definitivamente do cadastro, junto com as captações e propostas dele. Onde ele era só parceiro de Fifty, o registro fica com o outro corretor."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!toDelete) return;
                remove.mutate(toDelete.id, {
                  onSuccess: () => toast.success("Corretor excluído."),
                  onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível excluir o corretor.", { duration: 12000 }),
                });
                setToDelete(null);
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
