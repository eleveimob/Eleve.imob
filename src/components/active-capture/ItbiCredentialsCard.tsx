import { useState, type FormEvent } from "react";
import { KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useItbiCredentialStatus, useRemoveItbiCredentials, useSaveItbiCredentials } from "@/lib/itbiCredentials";

const formatCpf = (value: string) => {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  return digits.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/(\d{3})\.(\d{3})\.(\d{3})(\d)/, "$1.$2.$3-$4");
};

function CredentialForm({ userId, compact = false, onSaved }: { userId: string | null; compact?: boolean; onSaved?: () => void }) {
  const save = useSaveItbiCredentials(userId);
  const [cpf, setCpf] = useState("");
  const [password, setPassword] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cpf.replace(/\D/g, "").length !== 11) { toast.error("Informe os 11 dígitos do CPF."); return; }
    if (!password) { toast.error("Informe a senha do portal ITBI."); return; }
    try {
      await save.mutateAsync({ cpf, password });
      setCpf("");
      setPassword("");
      toast.success("Credenciais ITBI protegidas e salvas.");
      onSaved?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar as credenciais.");
    }
  }

  return (
    <form className={compact ? "space-y-3" : "mt-4 grid gap-3 sm:grid-cols-2"} onSubmit={(event) => void submit(event)}>
      <label className="space-y-1.5"><span className="text-[11px] font-bold text-zinc-600">CPF</span><Input value={cpf} onChange={(event) => setCpf(formatCpf(event.target.value))} inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" className="h-10 rounded-xl" /></label>
      <label className="space-y-1.5"><span className="text-[11px] font-bold text-zinc-600">Senha</span><Input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="off" placeholder="Sua senha do ITBI" className="h-10 rounded-xl" /></label>
      <div className={compact ? "pt-1" : "sm:col-span-2"}><Button type="submit" disabled={save.isPending} className="w-full rounded-xl bg-black text-white hover:bg-black/85">{save.isPending ? "Protegendo…" : "Salvar login ITBI"}</Button></div>
    </form>
  );
}

/** Cartão mostrado ao lado da busca somente enquanto o usuário não configurou o acesso ITBI. */
export function ItbiLoginCard({ userId, demoMode }: { userId: string | null; demoMode: boolean }) {
  const status = useItbiCredentialStatus(demoMode ? null : userId);
  if (demoMode || status.data?.configured) return null;

  return (
    <aside className="rounded-[1.4rem] border border-orange-500/25 bg-[linear-gradient(145deg,rgba(255,247,237,.95),rgba(255,255,255,.98))] p-5 shadow-[0_18px_50px_-38px_rgba(244,122,32,.55)]">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-black text-orange-300"><KeyRound className="size-4.5" /></span>
        <div><p className="text-[10px] font-black uppercase tracking-[0.16em] text-orange-700">Acesso pessoal</p><h2 className="mt-1 text-sm font-black text-foreground">LOGIN ITBI — CARAGUATATUBA</h2></div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Salve seu CPF e sua senha do portal uma única vez. Eles são criptografados e vinculados somente à sua conta.</p>
      {status.isError ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">Não foi possível verificar seu login ITBI. Recarregue a página.</p> : null}
      <CredentialForm userId={userId} compact />
      <p className="mt-3 flex gap-1.5 text-[10px] leading-relaxed text-muted-foreground"><LockKeyhole className="mt-0.5 size-3 shrink-0" /> Depois de salvo, este cartão desaparece. Você pode alterar ou apagar em Configurações → Minha conta.</p>
    </aside>
  );
}

/** Área de manutenção das credenciais, sem revelar os valores já gravados. */
export function ItbiCredentialsSettings({ userId }: { userId: string | null }) {
  const status = useItbiCredentialStatus(userId);
  const remove = useRemoveItbiCredentials(userId);
  const [editing, setEditing] = useState(false);

  async function removeCredentials() {
    if (!window.confirm("Apagar suas credenciais ITBI salvas? Você precisará cadastrá-las novamente para usar a integração.")) return;
    try {
      await remove.mutateAsync();
      setEditing(false);
      toast.success("Credenciais ITBI apagadas.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível apagar as credenciais.");
    }
  }

  return (
    <div className="space-y-3 border-t border-slate-100 pt-5">
      <div className="flex items-start gap-3">
        <span className="hidden size-9 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700 sm:flex"><ShieldCheck className="size-4" /></span>
        <div className="min-w-0 flex-1"><p className="text-sm font-bold text-foreground">Login ITBI — Caraguatatuba</p><p className="text-xs leading-relaxed text-muted-foreground">Seu CPF e senha do portal são criptografados no servidor. Por segurança, não podem ser exibidos novamente.</p></div>
      </div>
      {status.isLoading ? <p className="text-xs text-muted-foreground">Verificando configuração…</p> : null}
      {status.data?.configured && !editing ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800"><span className="mr-auto font-semibold">Login ITBI configurado.</span><Button type="button" size="sm" variant="outline" className="h-8 rounded-lg" onClick={() => setEditing(true)}>Alterar</Button><Button type="button" size="sm" variant="outline" disabled={remove.isPending} className="h-8 rounded-lg border-rose-200 text-rose-700 hover:bg-rose-100" onClick={() => void removeCredentials()}>Apagar</Button></div>
      ) : (
        <CredentialForm userId={userId} onSaved={() => setEditing(false)} />
      )}
    </div>
  );
}
