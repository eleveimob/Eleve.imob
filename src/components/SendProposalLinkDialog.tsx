import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Link2, Loader2, Mail, MessageCircle, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrokerMultiPicker } from "@/components/ui/broker-multi-picker";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Dialog } from "@/components/ui/dialog";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormFooter, SubmitButton, nativeSelectClass } from "@/components/ui/form-layout";
import { CepField } from "@/components/ui/cep-field";
import { Input } from "@/components/ui/input";
import { copyText } from "@/lib/clipboard";
import { digits, formatPhone } from "@/lib/formMasks";
import { parseMoney } from "@/lib/moneyText";
import {
  formatPropertyAddress, isDialablePhone, proposalLinkMessages, proposalLinkOriginIsOfficial, proposalLinkUrl, useCreateProposalLink, type CreatedProposalLink, type ProposalLinkKind,
} from "@/lib/proposalLinks";
import { useManagerDirectory } from "@/lib/managerDirectory";
import { useBrokerDirectory, useBrokers } from "@/lib/queries";
import { useCurrentAccess } from "@/lib/management";
import { whatsappLink } from "@/lib/leadsCore";

const VALID_DAYS_KEY = "proposal-link-valid-days";
function rememberedValidDays() { try { const saved = window.localStorage.getItem(VALID_DAYS_KEY); return saved && ["3", "7", "15", "30", "60"].includes(saved) ? saved : "15"; } catch { return "15"; } }

export function SendProposalLinkDialog({ open, onOpenChange, defaultBrokerId, leadId = null, prefill, initialKind = "purchase" }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultBrokerId: string | null;
  leadId?: string | null;
  prefill?: { proponentName?: string; proponentPhone?: string; proponentEmail?: string; propertyCode?: string; propertyAddress?: string } | null;
  initialKind?: ProposalLinkKind;
}) {
  const ownBrokers = useBrokers();
  const directory = useBrokerDirectory(true);
  // Parceiros Fifty: toda a equipe ativa (a tabela de corretores só mostra à conta a própria linha ou a equipe).
  const brokers = { data: directory.data?.length ? directory.data : ownBrokers.data, isLoading: directory.isLoading && ownBrokers.isLoading };
  const create = useCreateProposalLink();
  const isManager = useCurrentAccess().data?.isManager ?? false;
  const [onBehalfOf, setOnBehalfOf] = useState("");
  const [kind, setKind] = useState<ProposalLinkKind>("purchase");
  const [propertyCode, setPropertyCode] = useState("");
  const [propertyAddress, setPropertyAddress] = useState("");   // texto vindo do lead; vale só se o corretor não preencher o endereço abaixo
  const [addr, setAddr] = useState({ zip: "", street: "", number: "", complement: "", neighborhood: "", city: "", state: "", condominium: "" });
  const [askingValue, setAskingValue] = useState("");
  // Dados que já vêm do lead (quando o link é criado a partir dele) seguem junto, sem campo na tela; o cliente confere tudo no formulário do link.
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [coBrokerIds, setCoBrokerIds] = useState<string[]>([]);
  const [validDays, setValidDays] = useState("15");
  const [managerId, setManagerId] = useState("");
  const managers = useManagerDirectory(open);
  const [created, setCreated] = useState<CreatedProposalLink | null>(null);
  const [copied, setCopied] = useState<"link" | "code" | "message" | null>(null);
  const [messageDraft, setMessageDraft] = useState("");
  const [shareable, setShareable] = useState(false);
  useEffect(() => { setShareable(typeof navigator !== "undefined" && typeof navigator.share === "function"); }, []);
  const activeBrokers = useMemo(() => (brokers.data ?? []).filter((broker: any) => broker.active !== false), [brokers.data]);
  const me = activeBrokers.find((broker: any) => broker.id === defaultBrokerId);

  // Reinicia o formulário só ao ABRIR o diálogo. `prefill` e `initialKind` são lidos pela referência mais recente, sem entrar nas dependências:
  // se o pai recriar o objeto `prefill` enquanto o corretor digita, o que ele escreveu não é apagado.
  const latest = useRef({ prefill, initialKind });
  latest.current = { prefill, initialKind };
  useEffect(() => {
    if (!open) return;
    const { prefill, initialKind } = latest.current;
    setOnBehalfOf(defaultBrokerId ?? ""); setKind(initialKind); setPropertyCode(prefill?.propertyCode ?? ""); setPropertyAddress(prefill?.propertyAddress ?? ""); setAddr({ zip: "", street: "", number: "", complement: "", neighborhood: "", city: "", state: "", condominium: "" }); setAskingValue("");
    setName(prefill?.proponentName ?? ""); setPhone(prefill?.proponentPhone ? formatPhone(prefill.proponentPhone) : ""); setEmail(prefill?.proponentEmail ?? ""); setCoBrokerIds([]); setManagerId(""); setValidDays(rememberedValidDays()); setCreated(null); setCopied(null); setMessageDraft("");
  }, [open]);

  const phoneInvalid = phone.trim() !== "" && !isDialablePhone(phone);
  const emailInvalid = email.trim() !== "" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const canSubmit = !phoneInvalid && !emailInvalid;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) { toast.error("Confira o WhatsApp e o e-mail do cliente."); return; }
    if (isManager && !onBehalfOf) { toast.error("Escolha o corretor em nome de quem o link será enviado."); return; }
    try {
      const result = await create.mutateAsync({
        kind, propertyCode: propertyCode.trim().toUpperCase(), propertyAddress: addr.street.trim() || addr.zip.replace(/\D/g, "").length === 8 ? formatPropertyAddress(addr) : [propertyAddress.trim(), addr.condominium.trim() ? `Condomínio ${addr.condominium.trim()}` : ""].filter(Boolean).join(" · "), askingValue: parseMoney(askingValue) || null,
        proponentName: name.trim(), proponentPhone: digits(phone), proponentEmail: email.trim(), proponentCpf: "", coBrokerIds, managerBrokerId: managerId || null, leadId, brokerId: isManager ? onBehalfOf : null, validDays: Math.max(1, Math.min(60, Number(validDays) || 15)),
      });
      try { window.localStorage.setItem(VALID_DAYS_KEY, validDays); } catch { /* sem armazenamento: segue */ }
      setCreated(result);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar o link.");
    }
  }

  const url = created ? proposalLinkUrl(created.token) : "";
  const messages = created && created.code ? proposalLinkMessages({ proponentName: name, brokerName: (isManager ? activeBrokers.find((broker: any) => broker.id === onBehalfOf)?.name : me?.name) ?? null, propertyLabel: propertyCode || null, url, code: created.code, expiresAt: created.expires_at }) : null;
  const sentNow = created?.delivery && (created.delivery.whatsapp !== "skipped" || created.delivery.email !== "skipped") ? created.delivery : null;
  useEffect(() => { if (messages) setMessageDraft((current) => current || messages.link); }, [messages]);
  const linkMessage = messageDraft.trim() ? messageDraft : (messages?.link ?? "");
  const linkMessageLost = Boolean(messages) && !linkMessage.includes(url);
  async function share(text: string) {
    try { await navigator.share({ text }); } catch { /* cancelado pela pessoa */ }
  }
  async function copy(kind: "link" | "code" | "message", text: string) {
    await copyText(text, kind === "code" ? "Código copiado" : kind === "link" ? "Link copiado" : "Mensagem copiada");
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 2000);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogContent size="md">
        <FormDialogHeader title={created ? "Link de proposta pronto" : "Enviar link de proposta"} description={created ? "Envie o link e o código em mensagens separadas." : "O cliente preenche, autentica, tira a selfie e assina; a proposta chega pronta para você."} />
        {created && messages ? (
          <>
            <FormBody>
              <div className="space-y-4" data-testid="proposal-link-result">
                {!proposalLinkOriginIsOfficial() ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Atenção: você está num endereço de teste ou prévia. Abra o sistema pelo endereço oficial antes de enviar o link a clientes.</p> : null}
                <div>
                  <p className="mb-1 text-xs font-bold text-muted-foreground">Link</p>
                  <div className="flex gap-2"><Input readOnly value={url} onFocus={(event) => event.currentTarget.select()} className="font-mono text-xs" aria-label="Link da proposta" /><Button type="button" variant="outline" onClick={() => void copy("link", url)}>{copied === "link" ? <Check className="size-4" /> : <Copy className="size-4" />} Copiar link</Button></div>
                </div>
                {sentNow ? (
                  <div className="space-y-1" data-testid="auto-send-status">
                    {([["whatsapp", "WhatsApp"], ["email", "E-mail"]] as const).map(([channel, label]) => {
                      const status = sentNow[channel];
                      if (status === "skipped") return null;
                      return <p key={channel} className={`rounded-lg border px-3 py-2 text-xs ${status === "sent" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>{status === "sent" ? `${label}: link e código também enviados ao cliente (${sentNow.masked?.[channel]}).` : `${label}: o envio automático para ${sentNow.masked?.[channel]} falhou; envie à mão pelos botões abaixo.`}</p>;
                    })}
                  </div>
                ) : null}
                <div>
                  <p className="mb-1 text-xs font-bold text-muted-foreground">Código de acesso (aparece só agora)</p>
                  <div className="flex gap-2"><Input readOnly value={created.code ?? ""} className="w-40 text-center font-mono text-lg tracking-[0.3em]" aria-label="Código de acesso" /><Button type="button" variant="outline" onClick={() => void copy("code", created.code ?? "")}>{copied === "code" ? <Check className="size-4" /> : <Copy className="size-4" />} Copiar código</Button></div>
                </div>
                <div>
                  <label htmlFor="proposal-link-message" className="mb-1 block text-xs font-bold text-muted-foreground">Mensagem do link (você pode editar antes de enviar)</label>
                  <textarea id="proposal-link-message" value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} rows={7} className="w-full rounded-xl border border-input bg-card p-3 text-sm" data-testid="link-message" />
                  {linkMessageLost ? <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">O link precisa continuar na mensagem. Restaure o texto original para enviar.</p> : null}
                  <button type="button" className="mt-1 text-xs font-semibold underline" onClick={() => setMessageDraft(messages.link)}>Restaurar texto original</button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" disabled={linkMessageLost} onClick={() => void copy("message", linkMessage)}>{copied === "message" ? <Check className="size-4" /> : <Copy className="size-4" />} Copiar mensagem do link</Button>
                  <Button type="button" variant="outline" onClick={() => void copy("code", messages.code)}><Copy className="size-4" /> Copiar mensagem do código</Button>
                  {shareable ? <Button type="button" variant="outline" disabled={linkMessageLost} onClick={() => void share(linkMessage)}><Share2 className="size-4" /> Compartilhar</Button> : null}
                  {digits(phone).length >= 10 ? (
                    <>
                      <Button type="button" className="bg-emerald-600 text-white hover:bg-emerald-700" asChild><a href={whatsappLink(phone, linkMessage) ?? "#"} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" /> 1. Abrir link no WhatsApp</a></Button>
                      <Button type="button" variant="outline" asChild><a href={whatsappLink(phone, messages.code) ?? "#"} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" /> 2. Enviar o código</a></Button>
                    </>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">Se o WhatsApp ou o e-mail do cliente não receberam o envio automático, envie por aqui, e o código sempre em outra mensagem. O link vale até {new Date(created.expires_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}. Se perder o código, use "Reenviar" na lista: ele gera um novo link e um novo código.</p>
              </div>
            </FormBody>
            <FormFooter><Button type="button" onClick={() => onOpenChange(false)}>Concluir</Button></FormFooter>
          </>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
            <FormBody>
              <div className="space-y-4">
                <fieldset className="space-y-3 rounded-xl border border-input p-3">
                  <legend className="px-1 text-sm font-semibold">Endereço do imóvel (opcional)</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="space-y-1.5 text-sm font-semibold">CEP<CepField value={addr.zip} onValueChange={(zip) => setAddr((c) => ({ ...c, zip }))} onAddress={(a) => setAddr((c) => ({ ...c, street: a.street || c.street, neighborhood: a.neighborhood || c.neighborhood, city: a.city || c.city, state: a.state || c.state }))} aria-label="CEP do imóvel" /></label>
                    <label className="space-y-1.5 text-sm font-semibold sm:col-span-2">Rua<Input value={addr.street} onChange={(event) => setAddr((c) => ({ ...c, street: event.target.value }))} maxLength={120} aria-label="Rua do imóvel" /></label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="space-y-1.5 text-sm font-semibold">Número<Input value={addr.number} onChange={(event) => setAddr((c) => ({ ...c, number: event.target.value }))} maxLength={20} aria-label="Número do imóvel" /></label>
                    <label className="space-y-1.5 text-sm font-semibold sm:col-span-2">Complemento (opcional)<Input value={addr.complement} onChange={(event) => setAddr((c) => ({ ...c, complement: event.target.value }))} maxLength={60} aria-label="Complemento do imóvel" /></label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-6">
                    <label className="space-y-1.5 text-sm font-semibold sm:col-span-2">Bairro<Input value={addr.neighborhood} onChange={(event) => setAddr((c) => ({ ...c, neighborhood: event.target.value }))} maxLength={80} aria-label="Bairro do imóvel" /></label>
                    <label className="space-y-1.5 text-sm font-semibold sm:col-span-3">Cidade<Input value={addr.city} onChange={(event) => setAddr((c) => ({ ...c, city: event.target.value }))} maxLength={80} aria-label="Cidade do imóvel" /></label>
                    <label className="space-y-1.5 text-sm font-semibold">UF<Input value={addr.state} onChange={(event) => setAddr((c) => ({ ...c, state: event.target.value.toUpperCase().slice(0, 2) }))} maxLength={2} aria-label="UF do imóvel" /></label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1.5 text-sm font-semibold">Condomínio (opcional)<Input value={addr.condominium} onChange={(event) => setAddr((c) => ({ ...c, condominium: event.target.value }))} maxLength={80} aria-label="Condomínio do imóvel" /></label>
                    <label className="space-y-1.5 text-sm font-semibold">Código do imóvel<Input value={propertyCode} onChange={(event) => setPropertyCode(event.target.value.toUpperCase())} maxLength={40} aria-label="Código do imóvel" placeholder="Ex.: AP0777" /></label>
                  </div>
                  <p className="text-xs text-muted-foreground">O cliente verá este endereço, já preenchido, na tela da proposta.</p>
                </fieldset>
                <fieldset className="space-y-3 rounded-xl border border-input p-3">
                  <legend className="px-1 text-sm font-semibold">Contato do cliente (opcional)</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1.5 text-sm font-semibold">WhatsApp do cliente<Input value={phone} onChange={(event) => setPhone(formatPhone(event.target.value))} inputMode="tel" autoComplete="off" aria-label="WhatsApp do cliente" aria-invalid={phoneInvalid} placeholder="(12) 99999-0000" />{phoneInvalid ? <span className="text-xs font-normal text-rose-600">Informe o telefone com DDD, como (12) 99999-0000.</span> : null}</label>
                    <label className="space-y-1.5 text-sm font-semibold">E-mail do cliente<Input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="off" aria-label="E-mail do cliente" aria-invalid={emailInvalid} placeholder="nome@exemplo.com" />{emailInvalid ? <span className="text-xs font-normal text-rose-600">Este e-mail não parece válido.</span> : null}</label>
                  </div>
                  <p className="text-xs text-muted-foreground">Se informar, o sistema também envia o link e, em outra mensagem, o código ao cliente, nos canais configurados (WhatsApp e e-mail). Você continua vendo o link e o código.</p>
                </fieldset>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm font-semibold">Tipo de proposta
                    <select className={nativeSelectClass} value={kind} onChange={(event) => setKind(event.target.value as ProposalLinkKind)} aria-label="Tipo de proposta"><option value="purchase">Compra</option><option value="rental">Locação</option></select>
                  </label>
                  <label className="space-y-1.5 text-sm font-semibold">Validade do link
                    <select className={nativeSelectClass} value={validDays} onChange={(event) => setValidDays(event.target.value)} aria-label="Validade do link">{["3", "7", "15", "30", "60"].map((days) => <option key={days} value={days}>{days} dias</option>)}</select>
                  </label>
                </div>
                {isManager ? (
                  <label className="block space-y-1.5 text-sm font-semibold">Enviar em nome do corretor
                    <select className={nativeSelectClass} value={onBehalfOf} onChange={(event) => { setOnBehalfOf(event.target.value); setCoBrokerIds((current) => current.filter((id) => id !== event.target.value)); }} aria-label="Corretor responsável pelo link"><option value="">Escolha o corretor…</option>{activeBrokers.map((broker: any) => <option key={broker.id} value={broker.id}>{broker.name}</option>)}</select>
                  </label>
                ) : null}
                <label className="block space-y-1.5 text-sm font-semibold">Gerente que está passando a proposta (opcional)
                  <select className={nativeSelectClass} value={managerId} onChange={(event) => setManagerId(event.target.value)} aria-label="Gerente da proposta"><option value="">{managers.isLoading ? "Carregando…" : "Sem gerente"}</option>{(managers.data ?? []).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select>
                </label>
                <label className="block space-y-1.5 text-sm font-semibold">Valor pedido (opcional)<CurrencyInput value={askingValue} onChange={setAskingValue} placeholder="0,00" aria-label="Valor pedido" /></label>
                <BrokerMultiPicker label="Corretores parceiros (Fifty)" brokers={activeBrokers} selected={coBrokerIds} onChange={setCoBrokerIds} exclude={(isManager ? onBehalfOf : defaultBrokerId) ? [(isManager ? onBehalfOf : defaultBrokerId) as string] : []} />
              </div>
            </FormBody>
            <FormFooter><CancelButton onClick={() => onOpenChange(false)} /><SubmitButton disabled={create.isPending || !canSubmit}>{create.isPending ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />} Gerar link e código</SubmitButton></FormFooter>
          </form>
        )}
      </FormDialogContent>
    </Dialog>
  );
}
