import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Link2, Loader2, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrentAccess } from "@/lib/management";
import { linkHost, linkLogoCandidates, useDeleteUsefulLink, useSaveUsefulLink, useSwapUsefulLinks, useUsefulLinks, type UsefulLink } from "@/lib/usefulLinks";

export const Route = createFileRoute("/_authenticated/links-uteis")({
  head: () => ({ meta: [{ title: "Links úteis | ELEVE Gestão Imobiliária" }] }),
  component: UsefulLinksPage,
});

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function UsefulLinksPage() {
  const access = useCurrentAccess();
  const isManager = access.data?.isManager ?? false;
  const links = useUsefulLinks();
  const [adding, setAdding] = useState(false);
  const list = links.data ?? [];

  return (
    <div className="space-y-7">
      <header className="relative overflow-hidden rounded-[2rem] border border-[#dce6ef] eleve-hero px-6 py-7 text-white shadow-[0_22px_60px_-48px_rgba(0,0,0,.48)] sm:px-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-orange-300/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-orange-200"><Link2 className="size-3.5" /> Documentos</p>
            <h1 className="mt-2 text-3xl font-black tracking-[-0.04em] sm:text-4xl">Links úteis</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/65">Cartório, prefeitura, concessionárias e financiamento: os sites do dia a dia da imobiliária em um só lugar.</p>
          </div>
          {isManager ? <Button type="button" className="h-11 rounded-xl bg-card px-5 font-bold text-foreground hover:bg-orange-50" onClick={() => setAdding(true)}><Plus className="size-4" /> Novo link</Button> : null}
        </div>
      </header>

      {adding ? <LinkEditor initial={{ title: "", description: "", url: "https://" }} position={(list[list.length - 1]?.position ?? 0) + 1} onDone={() => setAdding(false)} /> : null}

      {links.isLoading ? (
        <div className="surface flex justify-center p-14"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : links.isError ? (
        <div className="surface p-12 text-center text-sm text-muted-foreground">Não foi possível carregar os links agora. Atualize a página (Ctrl+F5); se continuar, avise em Suporte › Relatar problema.</div>
      ) : list.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((link, index) => <LinkCard key={link.id} link={link} previous={list[index - 1]} next={list[index + 1]} isManager={isManager} />)}
        </div>
      ) : (
        <div className="surface p-14 text-center text-sm text-muted-foreground">Nenhum link cadastrado.</div>
      )}
    </div>
  );
}

/** Faixa do logo: tenta cada fonte até uma carregar; ícones pequenos (favicons) ficam em um selo, logos completos ocupam a faixa. */
function LinkLogo({ url, custom, title, compact = false }: { url: string; custom?: string | null; title: string; compact?: boolean }) {
  const candidates = linkLogoCandidates(url, custom);
  const [index, setIndex] = useState(0);
  const [small, setSmall] = useState(false);
  const src = candidates[index];
  const initials = title.split(/\s+/).filter((word) => word.length > 2).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("") || "?";
  const box = compact ? "h-12 w-24" : "h-24 w-full";
  return (
    <div className={`flex ${box} shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-black/[0.07] bg-gradient-to-br from-white to-[#f3f7fb] px-4`}>
      {src ? (
        <img
          key={src}
          src={src}
          alt={`Logo ${title}`}
          className={small ? "size-11 rounded-xl object-contain shadow-sm" : compact ? "max-h-9 max-w-full object-contain" : "max-h-14 max-w-[85%] object-contain"}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={(event) => {
            const image = event.currentTarget;
            // O Google devolve um globo genérico de 16px quando não conhece o site: trata como falha.
            if (image.naturalWidth <= 16 && index < candidates.length - 1) setIndex(index + 1);
            else setSmall(image.naturalWidth < 80 && image.naturalHeight < 80);
          }}
          onError={() => setIndex(index + 1)}
        />
      ) : (
        <span className="flex size-12 items-center justify-center rounded-xl bg-black text-sm font-black text-white">{initials}</span>
      )}
    </div>
  );
}

function LinkCard({ link, previous, next, isManager }: { link: UsefulLink; previous?: UsefulLink; next?: UsefulLink; isManager: boolean }) {
  const [editing, setEditing] = useState(false);
  const remove = useDeleteUsefulLink();
  const swap = useSwapUsefulLinks();

  if (editing) return <LinkEditor initial={{ id: link.id, title: link.title, description: link.description ?? "", url: link.url, logoUrl: link.logo_url ?? "" }} onDone={() => setEditing(false)} />;

  return (
    <article className="group surface flex flex-col gap-4 p-5 transition-all hover:-translate-y-0.5 hover:shadow-[0_24px_60px_-38px_rgba(4,29,61,.55)]">
      <LinkLogo url={link.url} custom={link.logo_url} title={link.title} />
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-black leading-snug text-foreground">{link.title}</h2>
          {link.description ? <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{link.description}</p> : null}
          <p className="mt-2 truncate text-[11px] font-semibold text-orange-500">{linkHost(link.url)}</p>
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <Button type="button" className="rounded-xl bg-black" asChild>
          <a href={link.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" /> Abrir site</a>
        </Button>
        {isManager ? (
          <div className="ml-auto flex items-center gap-1">
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Subir" disabled={!previous || swap.isPending} onClick={() => previous && swap.mutate({ a: link, b: previous })}><ArrowUp className="size-4" /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Descer" disabled={!next || swap.isPending} onClick={() => next && swap.mutate({ a: link, b: next })}><ArrowDown className="size-4" /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Editar" onClick={() => setEditing(true)}><Pencil className="size-4" /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-8 text-rose-600" aria-label="Excluir" disabled={remove.isPending} onClick={() => { if (window.confirm(`Excluir o link "${link.title}"?`)) remove.mutate(link.id, { onError: (error) => toast.error(errorText(error, "Não foi possível excluir.")) }); }}><Trash2 className="size-4" /></Button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function LinkEditor({ initial, position, onDone }: { initial: { id?: string; title: string; description: string; url: string; logoUrl?: string }; position?: number; onDone: () => void }) {
  const save = useSaveUsefulLink();
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [url, setUrl] = useState(initial.url);
  const [logoUrl, setLogoUrl] = useState(initial.logoUrl ?? "");
  return (
    <div className="surface space-y-3 p-5">
      <div className="flex items-center gap-3">
        <LinkLogo url={/^https?:\/\/.+\..+/.test(url) ? url : "https://www.eleveimob.com.br"} custom={logoUrl} title={title || "Novo link"} compact />
        <p className="text-sm font-black text-foreground">{initial.id ? "Editar link" : "Novo link"}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label>Nome do site</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></div>
        <div className="space-y-1.5"><Label>Endereço (URL)</Label><Input value={url} onChange={(e) => setUrl(e.target.value)} maxLength={600} /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label>Descrição (opcional)</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} /></div>
        <div className="space-y-1.5"><Label>Logo (opcional)</Label><Input value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} maxLength={600} placeholder="Endereço da imagem do logo (https://...)" /></div>
      </div>
      <p className="text-[11px] text-muted-foreground">Sem logo informado, o sistema usa o logo oficial do site automaticamente.</p>
      <div className="flex gap-2">
        <Button type="button" className="rounded-xl bg-black" disabled={save.isPending} onClick={() => save.mutate({ id: initial.id, title, description, url, position, logoUrl, hadLogo: Boolean(initial.logoUrl) }, { onSuccess: () => { toast.success("Link salvo."); onDone(); }, onError: (error) => toast.error(errorText(error, "Não foi possível salvar.")) })}>
          {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Salvar
        </Button>
        <Button type="button" variant="ghost" className="rounded-xl" onClick={onDone}><X className="size-4" /> Cancelar</Button>
      </div>
    </div>
  );
}
