import { useMemo, useState } from "react";
import { Check, ShieldCheck, Trash2, UserCog, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCurrentAccess } from "@/lib/management";
import { Switch } from "@/components/ui/switch";
import { PAGE_ACCESS_CATALOG, PAGE_ACCESS_SECTIONS, type PageAccessKey } from "@/lib/pageAccess";
import { USER_ROLE_LABELS, useAccessAccounts, useDeleteAccessAccount, useRbacAudit, useReplaceUserPagePermissions, useSetUserAccessRole, useUserPagePermissions, type AccessReviewRole } from "@/lib/accessReview";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function AccessControlPanel() {
  const accounts = useAccessAccounts(true);
  const access = useCurrentAccess();
  const deleteAccount = useDeleteAccessAccount();
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = accounts.data?.find((account) => account.id === selectedId) ?? accounts.data?.[0] ?? null;
  const permissions = useUserPagePermissions(selected?.id, Boolean(selected));
  const canDelete = Boolean(selected && selected.id !== access.data?.userId && selected.email?.toLowerCase() !== "arthur.barcellos@live.com");
  async function removeAccount() {
    if (!selected || !canDelete || deleteConfirm !== "EXCLUIR") return;
    try {
      await deleteAccount.mutateAsync(selected.id);
      setSelectedId(null);
      setDeleteOpen(false);
      setDeleteConfirm("");
      toast.success("Conta de acesso excluída. O cadastro do corretor e histórico comercial foram preservados.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível excluir a conta."); }
  }
  const save = useReplaceUserPagePermissions();
  const setRole = useSetUserAccessRole();
  const audit = useRbacAudit(true);
  const [roleDraft, setRoleDraft] = useState<AccessReviewRole | null>(null);
  const [draft, setDraft] = useState<Record<string, { view: boolean; manage: boolean }>>({});

  const effective = useMemo(() => {
    const saved = new Map((permissions.data ?? []).map((item) => [item.page_key, item.can_manage]));
    return Object.fromEntries(PAGE_ACCESS_CATALOG.map((page) => [page.key, draft[page.key] ?? { view: saved.has(page.key), manage: saved.get(page.key) === true }]));
  }, [permissions.data, draft]);

  function update(key: PageAccessKey, next: Partial<{ view: boolean; manage: boolean }>) {
    const current = effective[key] ?? { view: false, manage: false };
    setDraft((value) => ({ ...value, [key]: { ...current, ...next } }));
  }

  async function grantAll() {
    if (!selected) return;
    try {
      await save.mutateAsync({
        userId: selected.id,
        permissions: PAGE_ACCESS_CATALOG.map((page) => ({ page_key: page.key, can_manage: true })),
      });
      setDraft({});
      toast.success(`Todas as páginas e alterações foram liberadas para ${selected.full_name ?? selected.email ?? "o usuário"}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível liberar todos os acessos.");
    }
  }

  async function persist() {
    if (!selected) return;
    try {
      await save.mutateAsync({
        userId: selected.id,
        permissions: PAGE_ACCESS_CATALOG.filter((page) => effective[page.key]?.view).map((page) => ({ page_key: page.key, can_manage: Boolean(effective[page.key]?.manage) })),
      });
      setDraft({});
      toast.success(`Acessos de ${selected.full_name ?? selected.email ?? "usuário"} atualizados.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar os acessos.");
    }
  }

  if (accounts.isLoading) return <p className="px-5 py-5 text-sm text-muted-foreground">Carregando contas…</p>;
  if (accounts.isError) return <p className="px-5 py-5 text-sm text-rose-700">Não foi possível carregar as contas para configuração de acessos.</p>;
  if (!selected) return <p className="px-5 py-5 text-sm text-muted-foreground">Nenhuma conta aprovada disponível para configurar.</p>;

  return <div className="space-y-5 px-5 py-5 sm:px-6">
    <div className="flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-black text-orange-200"><UserCog className="size-5" /></span><div><p className="text-sm font-black text-foreground">Controle de acessos por página</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">O gestor possui acesso integral. Para cada conta, libere somente as páginas necessárias e, quando preciso, a permissão de alterar dados.</p></div></div>
    <div className="grid gap-5 lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <section className="h-fit overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70">
        <div className="border-b border-slate-200 px-4 py-3"><p className="text-xs font-black text-foreground">Usuários cadastrados</p><p className="mt-0.5 text-[11px] text-muted-foreground">{(accounts.data ?? []).length} conta(s) disponível(is)</p></div>
        <div className="max-h-[28rem] space-y-1 overflow-y-auto p-2">{(accounts.data ?? []).map((account) => {
          const active = selected.id === account.id;
          const status = account.access_status === "approved" ? "Ativo" : account.access_status === "rejected" ? "Recusado" : "Pendente";
          return <button key={account.id} type="button" onClick={() => { setSelectedId(account.id); setDeleteOpen(false); setDeleteConfirm(""); setDraft({}); window.requestAnimationFrame(() => document.getElementById("access-permissions")?.scrollIntoView({ behavior: "smooth", block: "start" })); }} className={`w-full rounded-xl border p-3 text-left transition ${active ? "border-orange-500 bg-card text-foreground shadow-sm" : "border-transparent bg-transparent text-slate-600 hover:border-orange-200 hover:bg-card"}`}><span className="flex items-start justify-between gap-2"><span className="min-w-0"><span className="block truncate text-xs font-bold">{account.full_name?.trim() || "Usuário sem nome"}</span><span className="mt-0.5 block truncate text-[10px] opacity-70">{account.email ?? "Sem e-mail"}</span></span><span className={`shrink-0 rounded-full px-2 py-0.5 text-[8px] font-black uppercase ${account.access_status === "approved" ? "bg-emerald-100 text-emerald-700" : account.access_status === "rejected" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>{status}</span></span></button>;
        })}</div>
      </section>
      <div id="access-permissions" className="min-w-0 space-y-4 scroll-mt-6">
        <div className="rounded-2xl border border-slate-200 bg-card px-4 py-3"><p className="text-[10px] font-black uppercase tracking-[0.14em] text-orange-700">Permissões da conta selecionada</p><p className="mt-1 text-sm font-black text-foreground">{selected.full_name?.trim() || selected.email || "Usuário"}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{selected.email ?? "Sem e-mail"}</p></div>
        <div className="rounded-2xl border border-slate-200 bg-card p-4">
          <p className="text-xs font-black text-foreground">Perfil de acesso</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Define o que a conta enxerga em todo o sistema (o banco aplica a regra). Gerente, Secretária e Jurídico recebem as páginas padrão do perfil; o Corretor mantém as permissões atuais. Para vincular corretores a um gerente, use a aba Equipes.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Select value={roleDraft ?? (selected.assigned_role ?? "corretor")} onValueChange={(value) => setRoleDraft(value as AccessReviewRole)}>
              <SelectTrigger className="h-10 w-52 rounded-xl" aria-label="Perfil de acesso"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(USER_ROLE_LABELS) as AccessReviewRole[]).map((role) => <SelectItem key={role} value={role}>{USER_ROLE_LABELS[role]}</SelectItem>)}</SelectContent>
            </Select>
            <Button type="button" className="rounded-xl bg-black" disabled={setRole.isPending || !roleDraft || roleDraft === (selected.assigned_role ?? "corretor")} onClick={() => selected && roleDraft && setRole.mutate({ userId: selected.id, role: roleDraft }, { onSuccess: () => { toast.success(`Perfil de ${selected.full_name ?? selected.email ?? "usuário"} atualizado para ${USER_ROLE_LABELS[roleDraft]}.`); setRoleDraft(null); setDraft({}); }, onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível alterar o perfil.") })}>Aplicar perfil</Button>
          </div>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4">
          <p className="text-xs font-black text-foreground">Excluir conta de acesso</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Remove permanentemente o login deste usuário; não exclui sua ficha de corretor nem seu histórico de vendas. A conta principal do gestor é protegida.</p>
          {!deleteOpen ? <Button type="button" variant="outline" className="mt-3 border-rose-300 text-rose-700" disabled={!canDelete} onClick={() => setDeleteOpen(true)}><Trash2 className="size-4" /> Excluir este usuário</Button> : <div className="mt-3 space-y-2"><p className="text-xs font-medium text-rose-800">Para excluir {selected.email}, digite EXCLUIR:</p><Input aria-label="Confirmação de exclusão" value={deleteConfirm} onChange={event => setDeleteConfirm(event.target.value)} placeholder="EXCLUIR" /><div className="flex gap-2"><Button type="button" variant="destructive" disabled={!canDelete || deleteConfirm !== "EXCLUIR" || deleteAccount.isPending} onClick={() => void removeAccount()}>Confirmar exclusão</Button><Button type="button" variant="outline" onClick={() => {setDeleteOpen(false);setDeleteConfirm("");}}>Cancelar</Button></div></div>}
        </div>
        <div className="flex flex-col gap-3 rounded-2xl border border-orange-200 bg-orange-50/55 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-xs font-black text-foreground">Liberação rápida</p><p className="mt-0.5 text-[11px] text-muted-foreground">Ativa todas as páginas e comandos de alteração desta conta.</p></div><Button type="button" className="rounded-xl bg-black" disabled={save.isPending} onClick={() => void grantAll()}><Zap className="size-4 text-orange-200" /> Ativar tudo</Button></div>
        <div className="overflow-hidden rounded-2xl border border-slate-200"><div className="grid grid-cols-[minmax(0,1fr)_62px_70px] gap-2 bg-slate-50 px-3 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-slate-500"><span>Página</span><span className="text-center">Ver</span><span className="text-center">Alterar</span></div>{PAGE_ACCESS_SECTIONS.map((section) => <div key={section}><div className="border-t border-slate-200 bg-zinc-950 px-3 py-2 text-[9px] font-black uppercase tracking-[0.18em] text-orange-200">{section}</div>{PAGE_ACCESS_CATALOG.filter((page) => page.section === section).map((page) => { const value = effective[page.key] ?? { view: false, manage: false }; return <div key={page.key} className="grid grid-cols-[minmax(0,1fr)_62px_70px] items-center gap-2 border-t border-slate-100 px-3 py-3"><div><p className="text-xs font-bold text-foreground">{page.label}</p><p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{page.description}</p></div><div className="flex justify-center"><Switch checked={value.view} onCheckedChange={(checked) => update(page.key, { view: checked, manage: checked ? value.manage : false })} aria-label={`Liberar ${page.label}`} /></div><div className="flex justify-center"><Switch checked={value.manage} disabled={!value.view} onCheckedChange={(checked) => update(page.key, { manage: checked })} aria-label={`Permitir alterações em ${page.label}`} /></div></div>; })}</div>)}</div>
        <div className="flex justify-end"><Button className="rounded-xl bg-black" disabled={save.isPending} onClick={() => void persist()}>{save.isPending ? "Salvando…" : <><Check className="size-4" /> Salvar acessos</>}</Button></div>
      </div>
    </div>
    <section className="rounded-2xl border border-slate-200 bg-card p-4">
      <p className="text-xs font-black text-foreground">Auditoria de perfis e equipes</p>
      <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-[11px] text-slate-600">
        {(audit.data ?? []).map((row) => {
          const who = (id: string | null) => (id ? (accounts.data ?? []).find((account) => account.id === id)?.full_name ?? id.slice(0, 8) : "sistema");
          const label = row.action === "role_changed" ? `perfil de ${who(row.target_user)}: ${String(row.detail.from ?? "—")} → ${String(row.detail.to ?? "—")}` : row.action === "team_link_added" ? "corretor vinculado a uma equipe" : row.action === "team_link_removed" ? "corretor removido de uma equipe" : "gerente da equipe alterado";
          return <li key={row.id} className="flex justify-between gap-3 border-b border-slate-100 py-1"><span>{label} · por {who(row.actor)}</span><span className="shrink-0 text-slate-400">{new Date(row.at).toLocaleString("pt-BR")}</span></li>;
        })}
        {!audit.isLoading && !(audit.data ?? []).length ? <li className="text-slate-400">Nenhuma mudança registrada ainda.</li> : null}
      </ul>
    </section>
    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><ShieldCheck className="size-3.5 text-orange-700" /> “Alterar” inclui os comandos de criação, edição e exclusão autorizados para aquela página.</p>
  </div>;
}