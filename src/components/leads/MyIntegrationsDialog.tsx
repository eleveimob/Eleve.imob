import { CheckCircle2, Copy, Dices, ExternalLink, Loader2, PlugZap, ShieldCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { brokerLeadWebhookUrl, sendTestLeadTo, useMyLeadIntegrations, useSaveMyLeadIntegration, type BrokerLeadIntegration, type PortalSource } from "@/lib/leads";
import { timeAgo } from "@/lib/leadsCore";

type Guide = { name: string; docs: Array<[string, string]>; steps: string[]; secretLabel: string; secretHint: string; needsEmail: boolean };

/** Passo a passo de cada portal, com as fontes oficiais. O ImovelWeb não publica um formato de entrega direta: ver a nota do card. */
const GUIDE: Record<PortalSource, Guide> = {
  canal_pro: {
    name: "Canal Pro (ZAP, VivaReal e OLX)",
    docs: [["Webhook de leads (Grupo OLX)", "https://developers.grupozap.com/webhooks/integration_leads.html"], ["Habilitar a integração", "https://developers.grupozap.com/leadManager/how_to_setup_integration.html"]],
    steps: [
      "Marque “Ativar” e salve. Você não cria chave: o Grupo OLX usa uma chave única do sistema, cadastrada pelo gestor.",
      "Copie o seu endereço acima. No Canal Pro (sua conta): iniciais no topo → Configurações de conta → Recebimento de leads.",
      "Cole o endereço em “URL de integração” e clique em Cadastrar. Os leads só chegam depois que o gestor concluir a homologação no Grupo OLX.",
      "Cada lead que chegar por este endereço entra só na SUA central de leads.",
    ],
    secretLabel: "",
    secretHint: "",
    needsEmail: false,
  },
  chaves_na_mao: {
    name: "Chaves na Mão",
    docs: [["Documentação de leads (oficial)", "https://github.com/chavesnamao/documentation/tree/main/docs/lead-documentation"]],
    steps: [
      "No Chaves na Mão, abra Meus Dados → Dados Adicionais e copie o “Token Integração de leads”.",
      "Informe abaixo o e-mail da sua conta no portal e o token, e salve.",
      "Envie para atendimento@chavesnamao.com.br: seu CPF/CNPJ, nome, e-mail cadastrado e o endereço do webhook abaixo.",
      "Depois da ativação, cada lead de imóvel da SUA conta chega aqui em tempo real, só na sua central.",
    ],
    secretLabel: "Token Integração de leads",
    secretHint: "O portal envia “Authorization: Basic base64(e-mail:token)”. Guardamos só o hash do token.",
    needsEmail: true,
  },
  imovelweb: {
    name: "ImovelWeb",
    docs: [["Gestor de Leads do Grupo OLX (ImovelWeb)", "https://developers.grupozap.com/leadManager/imovelweb_casamineira.html"], ["Habilitar a integração de leads", "https://developers.grupozap.com/leadManager/how_to_setup_integration.html"]],
    steps: [
      "Se você também usa o Canal Pro: peça a atendimento@imovelweb.com.br a ativação da integração com o Gestor de Leads do Grupo OLX e o código dela.",
      "No Gestor de Leads, em Configuração de Integração de Leads, escolha ImovelWeb e informe o código. Os leads passam a vir pela integração do Grupo OLX.",
      "Entrega direta: gere a chave, salve e pergunte ao suporte se o ImovelWeb envia usuário e chave (Basic Auth) para o seu endereço. Sem a chave, a entrega é recusada.",
      "Cada lead recebido entra só na SUA central.",
    ],
    secretLabel: "Chave (senha do Basic Auth)",
    secretHint: "Enviada como “Authorization: Basic base64(usuario:chave)”. Guardamos só o hash da chave.",
    needsEmail: false,
  },
};

function randomSecret() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function Panel({ integration }: { integration: BrokerLeadIntegration }) {
  const guide = GUIDE[integration.source];
  const save = useSaveMyLeadIntegration();
  const queryClient = useQueryClient();
  const [testing, setTesting] = useState(false);
  const [secret, setSecret] = useState("");
  const [email, setEmail] = useState(integration.account_email ?? "");
  const [enabled, setEnabled] = useState(integration.enabled);
  const url = brokerLeadWebhookUrl(integration.source, integration.id);
  const copy = async (value: string, done: string) => { try { await navigator.clipboard.writeText(value); toast.success(done); } catch { toast.error("Não consegui copiar."); } };

  return (
    <section className="rounded-2xl border p-5">
      <div className="flex items-start gap-3">
        <span className={integration.enabled ? "grid size-9 place-items-center rounded-xl bg-emerald-50 text-emerald-600" : "grid size-9 place-items-center rounded-xl bg-zinc-100 text-zinc-500"}><PlugZap className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-black">{guide.name}</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            {integration.enabled ? <span className="inline-flex items-center gap-1 font-semibold text-emerald-600"><CheckCircle2 className="size-3.5" /> Ativa</span> : "Desligada"}
            {integration.last_received_at ? ` · último lead ${timeAgo(integration.last_received_at)} · ${integration.received_count} recebido(s)` : " · nenhum lead recebido ainda"}
          </p>
          {integration.last_error ? <p className="mt-1 flex items-start gap-1 text-xs text-amber-700"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{integration.last_error}</p> : null}
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-zinc-600">Ativar<Switch checked={enabled} onCheckedChange={setEnabled} aria-label={`Ativar ${guide.name}`} /></label>
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-400">Seu endereço de webhook (exclusivo)</p>
          <div className="flex gap-2">
            <Input readOnly value={url} className="font-mono text-[11px]" onFocus={(event) => event.currentTarget.select()} />
            <Button type="button" variant="outline" className="shrink-0 rounded-xl" onClick={() => void copy(url, "Endereço copiado.")}><Copy className="size-4" /></Button>
          </div>
        </div>
        {guide.needsEmail ? (
          <div><p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-400">E-mail da sua conta no Chaves na Mão</p><Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="seu@email.com" /></div>
        ) : null}
        {guide.secretLabel ? <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-400">{guide.secretLabel}</p>
          <div className="flex gap-2">
            <Input type="text" autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)} placeholder={integration.has_secret ? "•••••••• (já configurada; preencha só para trocar)" : "Gere ou cole a chave"} className="font-mono text-xs" />
            {!guide.needsEmail ? <Button type="button" variant="outline" className="shrink-0 rounded-xl" onClick={() => setSecret(randomSecret())}><Dices className="size-4" /> Gerar</Button> : null}
            {secret ? <Button type="button" variant="outline" className="shrink-0 rounded-xl" onClick={() => void copy(secret, "Chave copiada.")}><Copy className="size-4" /></Button> : null}
          </div>
          <p className="mt-1 text-[11px] text-zinc-400">{guide.secretHint}</p>
        </div> : null}
        <Button
          type="button"
          className="rounded-xl bg-black"
          disabled={save.isPending}
          onClick={() => save.mutate({ source: integration.source, secret, accountEmail: email, enabled }, {
            onSuccess: () => { toast.success(enabled ? "Integração salva e ativa." : "Integração salva."); setSecret(""); },
            onError: (error) => toast.error((error as { message?: string } | null)?.message || "Não foi possível salvar a integração."),
          })}
        >
          {save.isPending ? <Loader2 className="size-4 animate-spin" /> : null} Salvar
        </Button>
        <Button
          type="button"
          variant="outline"
          className="ml-2 rounded-xl"
          disabled={testing || !integration.id}
          onClick={async () => {
            setTesting(true);
            const result = await sendTestLeadTo(url);
            setTesting(false);
            if (result.ok) { toast.success("Lead de teste criado na sua central (arquive depois)."); void queryClient.invalidateQueries({ queryKey: ["leads"] }); }
            else toast.error(`O teste falhou: ${result.error}`);
          }}
        >
          {testing ? <Loader2 className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5" />} Enviar lead de teste
        </Button>
      </div>

      <ol className="mt-4 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-zinc-600">{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      <div className="mt-3 flex flex-wrap gap-3">{guide.docs.map(([text, href]) => <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 hover:underline">{text}<ExternalLink className="size-3" /></a>)}</div>
    </section>
  );
}

/** Integrações de portal do próprio corretor: endereço e chave exclusivos; os leads entram só na central dele. */
export function MyIntegrationsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const integrations = useMyLeadIntegrations(open);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[92vh] w-[min(760px,96vw)] max-w-none gap-0 overflow-y-auto rounded-3xl p-0">
        <div className="border-b px-6 py-5">
          <DialogTitle className="text-xl font-black tracking-tight">Minhas integrações de portais</DialogTitle>
          <DialogDescription className="mt-1 flex items-start gap-1.5 text-xs"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600" /> Conecte a SUA conta de cada portal. Os leads dela entram só na sua central: o endereço e a chave são exclusivos seus e não mexem nas contas dos outros corretores.</DialogDescription>
        </div>
        <div className="space-y-4 p-6">
          {integrations.isLoading ? <div className="grid min-h-24 place-items-center"><Loader2 className="size-5 animate-spin text-orange-500" /></div>
            : integrations.isError ? <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{(integrations.error as { message?: string } | null)?.message ?? "Não foi possível carregar suas integrações."}</p>
            : (integrations.data ?? []).map((item) => <Panel key={`${item.id}-${integrations.dataUpdatedAt}`} integration={item} />)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
