import { CheckCircle2, Copy, ExternalLink, Loader2, PlugZap, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormBody, FormDialogContent, FormDialogHeader } from "@/components/ui/form-layout";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { leadWebhookUrl, sendTestLead, useBrokerIntegrationsOverview, useLeadIntegrations, useLeadWebhookEvents, useSaveLeadIntegration, type LeadIntegration, type LeadWebhookEvent } from "@/lib/leads";
import { timeAgo } from "@/lib/leadsCore";

type Source = "canal_pro" | "chaves_na_mao";

const GUIDE: Record<Source, { name: string; docs: Array<[string, string]>; steps: string[]; secretLabel: string; secretHint: string; needsEmail: boolean }> = {
  canal_pro: {
    name: "Canal Pro (ZAP, VivaReal e OLX)",
    docs: [["Documentação do webhook de leads", "https://developers.grupozap.com/webhooks/integration_leads.html"], ["Como habilitar no Canal Pro", "https://developers.grupozap.com/leadManager/how_to_setup_integration.html"]],
    steps: [
      "A chave é emitida pelo Grupo OLX para o sistema (uma só para todos os anunciantes). Peça a homologação por chamado.integracao@olxbr.com, informando o endereço abaixo.",
      "Cole aqui a SECRET_KEY que eles enviarem e salve. Ela também libera as integrações próprias dos corretores no Canal Pro.",
      "Valide o endereço na ferramenta de validação de endpoint do Grupo OLX.",
      "Para os leads da imobiliária, cadastre o endereço no Canal Pro em Configurações de conta → Recebimento de leads.",
    ],
    secretLabel: "SECRET_KEY do Grupo OLX",
    secretHint: "O Grupo OLX envia “Authorization: Basic base64(vivareal:chave)”. Guardamos só o hash da chave.",
    needsEmail: false,
  },
  chaves_na_mao: {
    name: "Chaves na Mão",
    docs: [["Documentação de leads (GitHub oficial)", "https://github.com/chavesnamao/documentation/tree/main/docs/lead-documentation"]],
    steps: [
      "No Chaves na Mão, abra Meus Dados → Dados Adicionais e copie o “Token Integração de leads”.",
      "Informe abaixo o e-mail da conta e o token e salve.",
      "Envie para atendimento@chavesnamao.com.br: CPF/CNPJ, nome da empresa, e-mail cadastrado e o endereço do webhook abaixo.",
      "Aguarde a ativação; a partir daí cada lead de imóvel chega aqui em tempo real (só leads novos, sem histórico).",
    ],
    secretLabel: "Token Integração de leads",
    secretHint: "Enviado como “Authorization: Basic base64(e-mail:token)”. Guardamos só o hash do token.",
    needsEmail: true,
  },
};

const OUTCOME: Record<LeadWebhookEvent["outcome"], { label: string; tone: string }> = {
  received: { label: "Recebido", tone: "bg-success/15 text-success" },
  duplicate: { label: "Repetido", tone: "bg-zinc-100 text-muted-foreground" },
  unauthorized: { label: "Recusado", tone: "bg-destructive/10 text-destructive" },
  invalid: { label: "Inválido", tone: "bg-amber-50 text-foreground" },
  error: { label: "Erro", tone: "bg-destructive/10 text-destructive" },
  test: { label: "Teste", tone: "bg-accent/10 text-accent" },
};

function Panel({ source, integration, events }: { source: Source; integration: LeadIntegration | undefined; events: LeadWebhookEvent[] }) {
  const guide = GUIDE[source];
  const save = useSaveLeadIntegration();
  const queryClient = useQueryClient();
  const [testing, setTesting] = useState(false);
  const [secret, setSecret] = useState("");
  const [email, setEmail] = useState(integration?.account_email ?? "");
  const [enabled, setEnabled] = useState(integration?.enabled ?? false);
  const url = leadWebhookUrl(source);
  const configured = Boolean(integration?.enabled);

  return (
    <section className="rounded-2xl border border-border p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className={configured ? "grid size-9 place-items-center rounded-xl bg-success/15 text-success" : "grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground"}><PlugZap className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-black">{guide.name}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {configured ? <span className="inline-flex items-center gap-1 font-semibold text-success"><CheckCircle2 className="size-3.5" /> Ativa</span> : "Desligada"}
            {integration?.last_received_at ? ` · último lead ${timeAgo(integration.last_received_at)} · ${integration.received_count} recebido(s)` : " · nenhum lead recebido ainda"}
          </p>
          {integration?.last_error ? <p className="mt-1 flex items-start gap-1 text-xs text-foreground"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{integration.last_error}</p> : null}
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">Ativar<Switch checked={enabled} onCheckedChange={setEnabled} aria-label={`Ativar ${guide.name}`} /></label>
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <label htmlFor={`${source}-webhook`} className="mb-1.5 block text-xs font-semibold text-foreground">Endereço do webhook</label>
          <div className="flex gap-2">
            <Input id={`${source}-webhook`} readOnly value={url} className="font-mono text-[11px]" onFocus={(event) => event.currentTarget.select()} />
            <Button type="button" variant="outline" className="min-h-11 shrink-0 sm:min-h-10" aria-label="Copiar endereço do webhook" onClick={async () => { try { await navigator.clipboard.writeText(url); toast.success("Endereço copiado."); } catch { toast.error("Não consegui copiar."); } }}><Copy className="size-4" /></Button>
          </div>
        </div>
        {guide.needsEmail ? (
          <div><label htmlFor={`${source}-email`} className="mb-1.5 block text-xs font-semibold text-foreground">E-mail da conta no Chaves na Mão</label><Input id={`${source}-email`} type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="conta@imobiliaria.com.br" /></div>
        ) : null}
        <div>
          <label htmlFor={`${source}-secret`} className="mb-1.5 block text-xs font-semibold text-foreground">{guide.secretLabel}</label>
          <div className="flex gap-2">
            <Input id={`${source}-secret`} type="text" autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)} placeholder={integration && configured ? "•••••••• (já configurada; preencha só para trocar)" : "Cole a chave"} className="font-mono text-xs" />
            
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">{guide.secretHint}</p>
        </div>
        <Button
          type="button"
          variant="premium"
          className="min-h-11 w-full sm:min-h-10 sm:w-auto"
          disabled={save.isPending}
          onClick={() => save.mutate({ source, secret, accountEmail: email, enabled }, {
            onSuccess: () => { toast.success(enabled ? "Integração salva e ativa." : "Integração salva."); setSecret(""); },
            onError: () => toast.error("Não foi possível salvar. Confira se você é gestor."),
          })}
        >
          {save.isPending ? <Loader2 className="size-4 animate-spin" /> : null} Salvar
        </Button>
      </div>

      <div className="mt-4 rounded-xl bg-muted/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-foreground">Últimas entregas</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-xl"
            disabled={testing}
            onClick={async () => {
              setTesting(true);
              const result = await sendTestLead(source);
              setTesting(false);
              if (result.ok) { toast.success("Lead de teste criado. Ele deve aparecer em “Novos” (arquive depois)."); void queryClient.invalidateQueries({ queryKey: ["leads"] }); void queryClient.invalidateQueries({ queryKey: ["lead-webhook-events"] }); }
              else toast.error(`O teste falhou: ${result.error}`);
            }}
          >
            {testing ? <Loader2 className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5" />} Enviar lead de teste
          </Button>
        </div>
        {events.length ? (
          <ul className="mt-2 divide-y text-xs">
            {events.slice(0, 6).map((event) => (
              <li key={event.id} className="flex items-center gap-2 py-1.5">
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${OUTCOME[event.outcome].tone}`}>{OUTCOME[event.outcome].label}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground" title={event.detail ?? undefined}>{event.detail ?? "—"}</span>
                <span className="shrink-0 text-[10px] text-muted-foreground">{timeAgo(event.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-xs text-muted-foreground">Nenhuma entrega registrada ainda. Use “Enviar lead de teste” para conferir que tudo funciona.</p>}
      </div>

      <ol className="mt-4 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      <div className="mt-3 flex flex-wrap gap-3">{guide.docs.map(([text, href]) => <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">{text}<ExternalLink className="size-3" /></a>)}</div>
    </section>
  );
}

/** Integrações de leads (gestor): endereço do webhook, credencial e o passo a passo de cada portal. */
export function IntegrationsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const integrations = useLeadIntegrations(open);
  const events = useLeadWebhookEvents(open);
  const brokerIntegrations = useBrokerIntegrationsOverview(open);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <FormDialogContent size="lg">
        <FormDialogHeader title="Integrações de leads" description="Os leads dos portais entram sozinhos no quadro, com aviso na hora para a equipe." />
        <FormBody className="space-y-4">
          {integrations.isLoading ? <div className="grid min-h-24 place-items-center"><Loader2 className="size-5 animate-spin text-accent" /></div> : (
            (["canal_pro", "chaves_na_mao"] as const).map((source) => <Panel key={`${source}-${integrations.dataUpdatedAt}`} source={source} integration={integrations.data?.find((item) => item.source === source)} events={(events.data ?? []).filter((event) => event.source === source)} />)
          )}
          <section className="rounded-2xl border border-border p-4 sm:p-5">
            <h3 className="text-sm font-black">Integrações próprias dos corretores</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">Cada corretor conecta a própria conta de portal em “Minhas integrações”; os leads dela entram direto na central dele. Aqui você só acompanha (sem ver chaves).</p>
            {(brokerIntegrations.data ?? []).length ? (
              <ul className="mt-3 divide-y text-xs">
                {(brokerIntegrations.data ?? []).map((item) => (
                  <li key={`${item.broker_id}${item.source}`} className="flex items-center gap-2 py-1.5">
                    <span className="min-w-0 flex-1 truncate font-semibold">{item.broker_name} · {item.source === "canal_pro" ? "Canal Pro" : item.source === "chaves_na_mao" ? "Chaves na Mão" : "ImovelWeb"}</span>
                    <span className={item.enabled ? "rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-bold text-success" : "rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground"}>{item.enabled ? "Ativa" : "Desligada"}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{item.received_count} lead(s){item.last_received_at ? ` · ${timeAgo(item.last_received_at)}` : ""}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-xs text-muted-foreground">Nenhum corretor ativou uma integração própria ainda.</p>}
          </section>
        </FormBody>
      </FormDialogContent>
    </Dialog>
  );
}
