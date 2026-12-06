import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormField, FormFooter, FormGrid, FormSection, SubmitButton, formShellClass } from "@/components/ui/form-layout";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBrokers } from "@/lib/queries";
import { useDeleteTeam, useSaveTeam, useTeams, type Team } from "@/lib/teams";

export function TeamsAdmin() {
  const teams = useTeams();
  const brokers = useBrokers();
  const remove = useDeleteTeam();
  const [editing, setEditing] = useState<Team | "new" | null>(null);
  const brokerName = (id: string | null) => (brokers.data ?? []).find((broker) => broker.id === id)?.name ?? "—";

  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-bold">Equipes de gerência</h2><p className="text-xs text-muted-foreground">Cada corretor participa de uma equipe. O gerente enxerga somente os resultados e a roleta da própria equipe.</p></div>
      <Button type="button" className="rounded-xl bg-black" onClick={() => setEditing("new")}><Plus className="size-4" /> Nova equipe</Button>
    </div>
    {teams.isLoading ? <p className="py-6 text-sm text-muted-foreground">Carregando…</p> : (teams.data ?? []).length ? <div className="grid gap-3 lg:grid-cols-2">
      {(teams.data ?? []).map((team) => <article key={team.id} className="rounded-2xl border bg-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div><h3 className="font-bold">{team.name}</h3><p className="mt-0.5 text-xs text-muted-foreground">Gerente: <strong className="text-foreground">{brokerName(team.manager_broker_id)}</strong>{team.sub_manager_broker_id ? <> · Subgerente: <strong className="text-foreground">{brokerName(team.sub_manager_broker_id)}</strong></> : null}</p></div>
          <div className="flex gap-1">
            <Button type="button" variant="ghost" size="icon" className="size-11 sm:size-8" aria-label="Editar equipe" onClick={() => setEditing(team)}><Pencil className="size-4" /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-11 text-destructive sm:size-8" aria-label="Excluir equipe" disabled={remove.isPending} onClick={() => { if (window.confirm(`Excluir a equipe "${team.name}"?`)) remove.mutate(team.id, { onSuccess: () => toast.success("Equipe excluída."), onError: () => toast.error("Não foi possível excluir a equipe.") }); }}><Trash2 className="size-4" /></Button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">{team.member_ids.length ? team.member_ids.map((id) => <span key={id} className="rounded-full border bg-muted/40 px-2.5 py-1 text-xs font-medium">{brokerName(id)}</span>) : <span className="text-xs text-muted-foreground">Sem corretores.</span>}</div>
      </article>)}
    </div> : <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">Nenhuma equipe criada ainda.</div>}
    {editing ? <TeamDialog team={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
  </section>;
}

function TeamDialog({ team, onClose }: { team: Team | null; onClose: () => void }) {
  const brokers = useBrokers();
  const teams = useTeams();
  const save = useSaveTeam();
  const [name, setName] = useState(team?.name ?? "");
  const [manager, setManager] = useState<string>(team?.manager_broker_id ?? "none");
  const [subManager, setSubManager] = useState<string>(team?.sub_manager_broker_id ?? "none");
  const [members, setMembers] = useState<string[]>(team?.member_ids ?? []);
  const active = (brokers.data ?? []);
  const otherTeam = (brokerId: string) => (teams.data ?? []).find((other) => other.id !== team?.id && other.member_ids.includes(brokerId))?.name;
  const toggle = (brokerId: string) => setMembers((current) => (current.includes(brokerId) ? current.filter((id) => id !== brokerId) : [...current, brokerId]));

  const doSave = () => save.mutate({ id: team?.id, name, managerBrokerId: manager === "none" ? null : manager, subManagerBrokerId: subManager === "none" || subManager === manager ? null : subManager, memberIds: members }, { onSuccess: () => { toast.success("Equipe salva."); onClose(); }, onError: (error) => toast.error((error as { message?: string } | null)?.message || "Não foi possível salvar a equipe.") });
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <FormDialogContent size="md">
      <FormDialogHeader title={team ? "Editar equipe" : "Nova equipe"} description="Defina o gerente, o subgerente e os corretores que fazem parte desta equipe." />
      <form className={formShellClass} noValidate onSubmit={(event) => { event.preventDefault(); if (!save.isPending) doSave(); }}>
        <FormBody>
          <FormSection title="Equipe">
            <FormField label="Nome da equipe" htmlFor="team-name" required><Input id="team-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Equipe Litoral Norte" autoComplete="off" /></FormField>
            <FormGrid>
              <FormField label="Gerente da equipe" htmlFor="team-manager">
                <Select value={manager} onValueChange={setManager}><SelectTrigger id="team-manager"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent><SelectItem value="none">Sem gerente</SelectItem>{active.map((broker) => <SelectItem key={broker.id} value={broker.id}>{broker.name}</SelectItem>)}</SelectContent></Select>
              </FormField>
              <FormField label="Subgerente da equipe" htmlFor="team-submanager" hint="O subgerente enxerga o mesmo que o gerente: resultados, roleta e escalas da equipe. Gerente e subgerente recebem o perfil Gerente automaticamente.">
                <Select value={subManager} onValueChange={setSubManager}><SelectTrigger id="team-submanager"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent><SelectItem value="none">Sem subgerente</SelectItem>{active.filter((broker) => broker.id !== manager).map((broker) => <SelectItem key={broker.id} value={broker.id}>{broker.name}</SelectItem>)}</SelectContent></Select>
              </FormField>
            </FormGrid>
          </FormSection>
          <FormSection title={`Corretores da equipe (${members.length})`} description="Ao incluir um corretor que já está em outra equipe, ele é movido para esta.">
            <div className="max-h-64 divide-y divide-border overflow-y-auto rounded-xl border border-border">
              {active.map((broker) => <label key={broker.id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2.5 text-sm hover:bg-muted/40">
                <Checkbox checked={members.includes(broker.id)} onCheckedChange={() => toggle(broker.id)} />
                <BrokerAvatar name={broker.name} photoUrl={broker.photo_url} className="size-8" />
                <span className="min-w-0 flex-1 truncate font-medium">{broker.name}</span>
                {otherTeam(broker.id) ? <span className="shrink-0 text-xs text-muted-foreground">hoje em {otherTeam(broker.id)}</span> : null}
              </label>)}
            </div>
          </FormSection>
        </FormBody>
        <FormFooter status={save.isPending ? "Salvando a equipe…" : null}>
          <CancelButton onClick={onClose} />
          <SubmitButton pending={save.isPending}>Salvar equipe</SubmitButton>
        </FormFooter>
      </form>
    </FormDialogContent>
  </Dialog>;
}
