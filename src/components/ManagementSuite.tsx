import { Award, CheckCircle2, Copy, KeyRound, Loader2, ShieldCheck, UserCheck2, UserRound, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { isResetAuthorized, useAuthorizePasswordReset, useDismissPasswordReset, usePasswordResets, usePendingAccessUsers, useReviewUserAccess, USER_ROLE_LABELS, type AccessReviewRole } from "@/lib/accessReview";
import { useCurrentAccess } from "@/lib/management";

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error && "message" in error && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return fallback;
}

export function ManagerSuite() {
  const access = useCurrentAccess();
  // Conta de desenvolvedor também aprova o primeiro acesso de qualquer cargo, mesmo com o modo desenvolvedor desligado (o banco limita a cadastros pendentes).
  const isManagerAccount = Boolean(access.data?.isManager);
  const canReview = isManagerAccount || Boolean(access.data?.developer?.enabled);
  const pending = usePendingAccessUsers(canReview);
  const review = useReviewUserAccess();
  const resets = usePasswordResets(canReview);
  const dismissReset = useDismissPasswordReset();
  const authorizeReset = useAuthorizePasswordReset();
  const [roles,setRoles] = useState<Record<string, AccessReviewRole>>({});

  if (!canReview) return null;

  return (
    <section className="space-y-5">
      <div className="flex items-center gap-2">
        <Award className="size-4 text-accent" />
        <h2 className="text-sm font-semibold uppercase tracking-[0.1em]">{isManagerAccount ? "Central do gestor" : "Aprovação de acessos"}</h2>
      </div>

      {(resets.data ?? []).length ? (
        <div className="rounded-[1.8rem] border border-orange-200 bg-orange-50/60 p-4 sm:p-5">
          <p className="flex items-center gap-2 text-sm font-semibold"><KeyRound className="size-4 text-orange-700" /> Pedidos de nova senha</p>
          <p className="mt-1 text-xs text-muted-foreground">O usuário pediu para trocar a senha. Se foi ele mesmo, toque em <strong>Autorizar</strong>: na mesma hora a tela dele libera a nova senha, sem código para digitar. Se não reconhece o pedido, toque em Dispensar.</p>
          <ul className="mt-3 space-y-2">
            {(resets.data ?? []).map((request) => {
              const authorized = isResetAuthorized(request);
              return (
                <li key={request.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-3 py-2.5">
                  <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                    <p className="truncate text-sm font-semibold">{request.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{request.email} · pedido às {new Date(request.created_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}</p>
                  </div>
                  {authorized ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700"><CheckCircle2 className="size-4" /> Autorizado</span>
                  ) : (
                    <>
                      <button type="button" aria-label="Copiar código alternativo" title={`Código alternativo: ${request.code}`} className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground" onClick={() => { void navigator.clipboard?.writeText(request.code).then(() => toast.success("Código copiado.")); }}><Copy className="size-4" /></button>
                      <Button type="button" size="sm" className="bg-black hover:bg-zinc-900" disabled={authorizeReset.isPending} onClick={() => authorizeReset.mutate(request.id, { onSuccess: () => toast.success(`Autorizado: ${request.name} já pode definir a nova senha.`), onError: (error) => toast.error(errorMessage(error, "Não foi possível autorizar.")) })}>{authorizeReset.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />} Autorizar</Button>
                    </>
                  )}
                  <Button type="button" size="sm" variant="outline" disabled={dismissReset.isPending} onClick={() => dismissReset.mutate(request.id, { onSuccess: () => toast.success("Pedido dispensado."), onError: (error) => toast.error(errorMessage(error, "Não foi possível dispensar o pedido.")) })}>Dispensar</Button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="overflow-hidden rounded-[1.8rem] border border-border/70 bg-card shadow-[0_20px_65px_-45px_rgba(15,23,42,.5)]">
        <div className="flex items-center justify-between gap-4 border-b border-border/70 bg-gradient-to-r from-primary/[0.04] to-accent/[0.04] px-5 py-5 sm:px-6">
          <div>
            <p className="text-sm font-semibold">Autorizações de acesso</p>
            <p className="mt-1 text-xs text-muted-foreground">
              O gestor escolhe o cargo de cada usuário. Nenhum cadastro libera acesso até ser aprovado.
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-xl bg-accent/10">
            <UserCheck2 className="size-5 text-accent" />
          </div>
        </div>

        <div className="p-4 sm:p-5">
          {pending.isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : (pending.data ?? []).length ? (
            <div className="space-y-4">
              {(pending.data ?? []).map((user) => (
                <article key={user.id} className="rounded-2xl border border-border/70 bg-background/70 p-4 sm:p-5">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex items-center gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/8 text-sm font-bold text-primary">
                          {(user.full_name || user.email || "U").trim().charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{user.full_name || "Novo usuário"}</p>
                          <p className="truncate text-xs text-muted-foreground">{user.email || "E-mail não informado"}</p>
                        </div>
                      </div>
                      <div className="mt-3 inline-flex items-center gap-2 rounded-xl border border-orange-500/15 bg-orange-500/[0.05] px-3 py-2">
                        <UserRound className="size-4 text-orange-500" />
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-[0.12em] text-orange-700">Cargo solicitado para aprovação</p>
                          <p className="mt-0.5 text-[10px] text-muted-foreground">O acesso a páginas e operações será definido pelo cargo selecionado e pelas regras do Supabase.</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-end gap-2 lg:shrink-0 lg:flex-nowrap lg:items-center">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={review.isPending}
                        className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                        onClick={() => {
                          review.mutate(
                            { userId: user.id, decision: "reject" },
                            {
                              onSuccess: () => toast.success("Acesso recusado."),
                              onError: (error) => toast.error(errorMessage(error, "Não foi possível recusar o acesso.")),
                            },
                          );
                        }}
                      >
                        <X className="size-3.5" />
                        Recusar
                      </Button>
                      <label className="order-first flex w-full flex-col gap-1.5 text-xs font-medium text-zinc-600 sm:order-none sm:w-auto sm:min-w-40"><span>Cargo do usuário</span><select aria-label={`Cargo de ${user.full_name ?? user.email ?? "usuário"}`} className="min-h-10 rounded-xl border border-zinc-200 bg-card px-3 text-sm text-foreground" value={roles[user.id] ?? "corretor"} onChange={(event) => setRoles((prev) => ({ ...prev, [user.id]: event.target.value as AccessReviewRole }))}>{(Object.keys(USER_ROLE_LABELS) as AccessReviewRole[]).map((role) => <option key={role} value={role}>{USER_ROLE_LABELS[role]}</option>)}</select></label>
                          <Button
                        size="sm"
                        disabled={review.isPending}
                        onClick={() => {
                          review.mutate(
                            { userId: user.id, role: roles[user.id] ?? "corretor", decision: "approve" },
                            {
                              onSuccess: () => toast.success(`Acesso aprovado: ${USER_ROLE_LABELS[roles[user.id] ?? "corretor"]}.`),
                              onError: (error) => toast.error(errorMessage(error, "Não foi possível autorizar o acesso.")),
                            },
                          );
                        }}
                      >
                        {review.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
                        Autorizar
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="px-4 py-12 text-center">
              <ShieldCheck className="mx-auto size-6 text-emerald-600" />
              <p className="mt-3 text-sm font-semibold">Nenhuma autorização pendente</p>
              <p className="mt-1 text-xs text-muted-foreground">Novos cadastros aparecerão aqui automaticamente.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
