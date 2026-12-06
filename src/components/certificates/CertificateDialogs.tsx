import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormField, FormFooter, FormGrid, FormSection, SubmitButton, formShellClass, useFieldErrors } from "@/components/ui/form-layout";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { dateBR } from "@/lib/format";
import { dossierFromContract } from "@/lib/dossierFromContract";
import { SCAN_ACCEPT, scanSaleContract } from "@/lib/saleContractScan";
import type { CertificateDossier, CertificateParty, DossierInput, PartyInput } from "@/lib/certificates";

type Option = { id: string; name: string };
export type ImportSource = { id: string; kind: "sale" | "proposal"; label: string; property_code: string | null; property_address: string | null; seller_name: string | null; buyer_name: string | null; broker_id: string };

const blankDossier = (brokerId: string | null): DossierInput => ({
  title: "", broker_id: brokerId, property_code: null, registry_number: null, registry_office: null,
  municipal_registration: null, property_address: null, sale_id: null, proposal_id: null, notes: null,
});

const text = (value: string) => value.trim() || null;

/** Cria ou edita a ficha do imóvel. Ao criar, pode importar de uma venda ou proposta (com vendedor e comprador). */
export function DossierFormDialog({ open, onOpenChange, dossier, brokers, isManager, ownBrokerId, sources, saving, onSubmit }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dossier: CertificateDossier | null;
  brokers: Option[];
  isManager: boolean;
  ownBrokerId: string | null;
  sources: ImportSource[];
  saving: boolean;
  onSubmit: (dossier: DossierInput, parties: PartyInput[]) => void;
}) {
  const { errors, fail, clear } = useFieldErrors((message) => toast.error(message));
  const [form, setForm] = useState<DossierInput>(blankDossier(ownBrokerId));
  const [sourceKey, setSourceKey] = useState("none");
  const [importedParties, setImportedParties] = useState<PartyInput[]>([]);
  const sourceByKey = useMemo(() => new Map(sources.map((s) => [`${s.kind}:${s.id}`, s])), [sources]);

  useEffect(() => {
    if (!open) return;
    setForm(dossier ? { ...blankDossier(dossier.broker_id), ...dossier } : blankDossier(ownBrokerId));
    setSourceKey("none");
    setImportedParties([]);
    clear();
  }, [open, dossier, ownBrokerId, clear]);

  function applySource(key: string) {
    setSourceKey(key);
    const source = sourceByKey.get(key);
    if (!source) { setImportedParties([]); return; }
    setForm((current) => ({
      ...current,
      title: current.title || source.property_code || source.label,
      property_code: source.property_code ?? current.property_code,
      property_address: source.property_address ?? current.property_address,
      broker_id: isManager ? source.broker_id : current.broker_id,
      sale_id: source.kind === "sale" ? source.id : null,
      proposal_id: source.kind === "proposal" ? source.id : null,
    }));
    const party = (role: "seller" | "buyer", name: string | null): PartyInput[] => (name?.trim() ? [{ role, kind: "pf", name: name.trim(), document: null, birth_date: null, mother_name: null, father_name: null, email: null }] : []);
    setImportedParties([...party("seller", source.seller_name), ...party("buyer", source.buyer_name)]);
  }

  const [reading, setReading] = useState(false);
  async function readContract(file: File | undefined) {
    if (!file) return;
    setReading(true);
    try {
      const scan = await scanSaleContract(file);
      const draft = dossierFromContract(scan);
      setForm((current) => ({ ...current, ...draft.patch, title: current.title || draft.patch.title || "" }));
      setImportedParties(draft.parties);
      toast.success(draft.parties.length ? `Contrato lido: ${draft.parties.length} pessoa(s) e dados do imóvel preenchidos. Confira antes de criar.` : "Contrato lido, mas sem partes identificadas. Confira os campos.");
      for (const note of draft.notes) toast.message(note);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não consegui ler o contrato.");
    } finally {
      setReading(false);
    }
  }

  const set = (key: keyof DossierInput) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((current) => ({ ...current, [key]: event.target.value }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.title.trim()) return void fail("dossier-title", "Dê um nome ao dossiê (ex.: código ou endereço do imóvel).");
    if (!form.broker_id) return void fail("dossier-broker", "Escolha o corretor responsável.");
    onSubmit({
      ...form,
      title: form.title.trim(),
      property_code: text(form.property_code ?? ""),
      registry_number: text(form.registry_number ?? ""),
      registry_office: text(form.registry_office ?? ""),
      municipal_registration: text(form.municipal_registration ?? ""),
      property_address: text(form.property_address ?? ""),
      notes: text(form.notes ?? ""),
    }, importedParties);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogContent size="md">
        <FormDialogHeader
          title={dossier ? "Ficha do imóvel" : "Novo dossiê de certidões"}
          description={dossier ? "Esses dados aparecem no painel de emissão para copiar no portal." : "Comece pelo imóvel. Vendedores e compradores entram em seguida, no dossiê."}
        />
        <form onSubmit={submit} noValidate className={formShellClass}>
          <FormBody>
            {!dossier ? (
              <div className="space-y-1.5 rounded-2xl border border-accent/30 bg-accent/[0.06] p-3">
                <FormField label="Preencher a partir do contrato (PDF, Word ou foto)" htmlFor="dossier-contract-file" optional hint={reading ? <span className="inline-flex items-center gap-1"><Loader2 className="size-3 animate-spin motion-reduce:animate-none" />Lendo o contrato…</span> : "Preenche imóvel, matrícula, vendedores e compradores. Nada é salvo até você criar o dossiê; confira os dados."}>
                  <Input id="dossier-contract-file" type="file" accept={SCAN_ACCEPT} disabled={reading} className="h-auto py-2" onChange={(event) => { void readContract(event.target.files?.[0]); event.target.value = ""; }} />
                </FormField>
              </div>
            ) : null}
            {!dossier && sources.length ? (
              <div className="space-y-1.5 rounded-2xl border border-accent/30 bg-accent/[0.06] p-3">
                <FormField label="Importar de uma venda ou proposta" htmlFor="dossier-source" optional hint={importedParties.length ? `Também entram: ${importedParties.map((p) => `${p.name} (${p.role === "buyer" ? "comprador" : "vendedor"})`).join(", ")}. Complete CPF e demais dados depois.` : undefined}>
                  <Select value={sourceKey} onValueChange={applySource}>
                    <SelectTrigger id="dossier-source"><SelectValue /></SelectTrigger>
                    <SelectContent className="max-h-72">
                      <SelectItem value="none">Não importar</SelectItem>
                      {sources.map((source) => <SelectItem key={`${source.kind}:${source.id}`} value={`${source.kind}:${source.id}`}>{source.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </FormField>
              </div>
            ) : null}
            <FormSection title="Imóvel">
              <FormGrid>
                <FormField label="Nome do dossiê" htmlFor="dossier-title" required error={errors["dossier-title"]} span="full">
                  <Input id="dossier-title" value={form.title} onChange={(event) => { set("title")(event); clear("dossier-title"); }} placeholder="Ex.: AP1042 - Ed. Bellagio" maxLength={160} aria-invalid={errors["dossier-title"] ? true : undefined} />
                </FormField>
                {isManager ? (
                  <FormField label="Corretor responsável" htmlFor="dossier-broker" required error={errors["dossier-broker"]} span="full">
                    <Select value={form.broker_id ?? ""} onValueChange={(value) => { setForm((current) => ({ ...current, broker_id: value })); clear("dossier-broker"); }}>
                      <SelectTrigger id="dossier-broker"><SelectValue placeholder="Selecione" /></SelectTrigger>
                      <SelectContent className="max-h-72">{brokers.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </FormField>
                ) : null}
                <FormField label="Código do imóvel" htmlFor="dossier-code" optional><Input id="dossier-code" value={form.property_code ?? ""} onChange={set("property_code")} maxLength={80} autoComplete="off" /></FormField>
                <FormField label="Matrícula" htmlFor="dossier-registry" optional><Input id="dossier-registry" value={form.registry_number ?? ""} onChange={set("registry_number")} maxLength={40} autoComplete="off" /></FormField>
                <FormField label="Cartório de registro" htmlFor="dossier-office" optional><Input id="dossier-office" value={form.registry_office ?? ""} onChange={set("registry_office")} placeholder="Ex.: CRI de Caraguatatuba" maxLength={120} autoComplete="off" /></FormField>
                <FormField label="Inscrição municipal (IPTU)" htmlFor="dossier-municipal" optional><Input id="dossier-municipal" value={form.municipal_registration ?? ""} onChange={set("municipal_registration")} maxLength={60} autoComplete="off" /></FormField>
                <FormField label="Endereço do imóvel" htmlFor="dossier-address" optional span="full"><Input id="dossier-address" value={form.property_address ?? ""} onChange={set("property_address")} maxLength={300} autoComplete="off" /></FormField>
                <FormField label="Observações" htmlFor="dossier-notes" optional span="full"><Textarea id="dossier-notes" value={form.notes ?? ""} onChange={set("notes")} rows={2} maxLength={1000} /></FormField>
              </FormGrid>
            </FormSection>
          </FormBody>
          <FormFooter status={saving ? "Salvando…" : reading ? "Lendo o contrato…" : null}>
            <CancelButton onClick={() => onOpenChange(false)} />
            <SubmitButton pending={saving} disabled={reading}>{dossier ? "Salvar ficha" : "Criar dossiê"}</SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}

const blankParty: PartyInput = { role: "seller", kind: "pf", name: "", document: null, birth_date: null, mother_name: null, father_name: null, email: null };

/** Cadastro de vendedor ou comprador (PF ou PJ), com os dados que os portais pedem. */
export function PartyFormDialog({ open, onOpenChange, party, saving, onSubmit }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  party: CertificateParty | null;
  saving: boolean;
  onSubmit: (party: PartyInput) => void;
}) {
  const { errors, fail, clear } = useFieldErrors((message) => toast.error(message));
  const [form, setForm] = useState<PartyInput>(blankParty);
  useEffect(() => {
    if (open) clear();
    if (open) setForm(party ? { role: party.role, kind: party.kind, name: party.name, document: party.document, birth_date: party.birth_date, mother_name: party.mother_name, father_name: party.father_name, rg: party.rg ?? null, gender: party.gender ?? null, email: party.email } : blankParty);
  }, [open, party, clear]);
  const set = (key: keyof PartyInput) => (event: React.ChangeEvent<HTMLInputElement>) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const pf = form.kind === "pf";

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim()) return void fail("party-name", pf ? "Informe o nome." : "Informe a razão social.");
    const digits = (form.document ?? "").replace(/\D/g, "");
    if (digits && digits.length !== (pf ? 11 : 14)) return void fail("party-doc", pf ? "O CPF precisa ter 11 dígitos." : "O CNPJ precisa ter 14 dígitos.");
    onSubmit({
      ...form,
      name: form.name.trim().replace(/\s+/g, " "),
      document: digits || null,
      birth_date: form.birth_date || null,
      mother_name: pf ? text(form.mother_name ?? "") : null,
      father_name: pf ? text(form.father_name ?? "") : null,
      rg: pf ? text(form.rg ?? "") : null,
      gender: pf ? form.gender ?? null : null,
      email: text((form.email ?? "").toLowerCase()),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogContent size="md">
        <FormDialogHeader
          title={party ? "Editar pessoa" : "Adicionar vendedor ou comprador"}
          description="As certidões que valem para esta pessoa aparecem automaticamente no dossiê. Os dados ficam visíveis só para quem acessa este dossiê."
        />
        <form onSubmit={submit} noValidate className={formShellClass}>
          <FormBody>
            <FormSection title="Papel">
              <FormGrid>
                <FormField label="Papel na negociação" htmlFor="party-role">
                  <Select value={form.role} onValueChange={(value) => setForm((c) => ({ ...c, role: value as PartyInput["role"] }))}>
                    <SelectTrigger id="party-role"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="seller">Vendedor(a)</SelectItem><SelectItem value="buyer">Comprador(a)</SelectItem></SelectContent>
                  </Select>
                </FormField>
                <FormField label="Tipo" htmlFor="party-kind">
                  <Select value={form.kind} onValueChange={(value) => setForm((c) => ({ ...c, kind: value as PartyInput["kind"] }))}>
                    <SelectTrigger id="party-kind"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="pf">Pessoa física</SelectItem><SelectItem value="pj">Pessoa jurídica</SelectItem></SelectContent>
                  </Select>
                </FormField>
              </FormGrid>
            </FormSection>
            <FormSection title="Dados">
              <FormGrid>
                <FormField label={pf ? "Nome completo" : "Razão social"} htmlFor="party-name" required error={errors["party-name"]} span="full">
                  <Input id="party-name" value={form.name} onChange={(event) => { set("name")(event); clear("party-name"); }} maxLength={200} autoComplete="off" aria-invalid={errors["party-name"] ? true : undefined} />
                </FormField>
                <FormField label={pf ? "CPF" : "CNPJ"} htmlFor="party-doc" optional error={errors["party-doc"]}>
                  <MaskedInput id="party-doc" kind={pf ? "cpf" : "cnpj"} value={form.document ?? ""} onValueChange={(value) => { setForm((c) => ({ ...c, document: value })); clear("party-doc"); }} />
                </FormField>
                <FormField label={pf ? "Data de nascimento" : "Data de abertura"} htmlFor="party-birth" optional><DateInput id="party-birth" value={form.birth_date ?? ""} onValueChange={(value) => setForm((c) => ({ ...c, birth_date: value }))} /></FormField>
                {pf ? (
                  <>
                    <FormField label="Nome da mãe" htmlFor="party-mother" optional><Input id="party-mother" value={form.mother_name ?? ""} onChange={set("mother_name")} maxLength={200} autoComplete="off" /></FormField>
                    <FormField label="Nome do pai" htmlFor="party-father" optional><Input id="party-father" value={form.father_name ?? ""} onChange={set("father_name")} maxLength={200} autoComplete="off" /></FormField>
                    <FormField label="RG" htmlFor="party-rg" optional><Input id="party-rg" value={form.rg ?? ""} onChange={set("rg")} maxLength={30} autoComplete="off" /></FormField>
                    <FormField label="Gênero" htmlFor="party-gender" optional>
                      <Select value={form.gender ?? "none"} onValueChange={(value) => setForm((c) => ({ ...c, gender: value === "none" ? null : (value as "M" | "F") }))}>
                        <SelectTrigger id="party-gender"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="none">Não informado</SelectItem><SelectItem value="F">Feminino</SelectItem><SelectItem value="M">Masculino</SelectItem></SelectContent>
                      </Select>
                    </FormField>
                  </>
                ) : null}
                <FormField label="E-mail para receber certidões (TJSP e Justiça Federal)" htmlFor="party-email" optional span="full"><Input id="party-email" type="email" inputMode="email" value={form.email ?? ""} onChange={set("email")} maxLength={160} autoComplete="off" placeholder="nome@exemplo.com" /></FormField>
              </FormGrid>
            </FormSection>
          </FormBody>
          <FormFooter status={saving ? "Salvando…" : null}>
            <CancelButton onClick={() => onOpenChange(false)} />
            <SubmitButton pending={saving}>Salvar</SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}

export function sourceLabel(kind: "sale" | "proposal", code: string | null, date: string, buyer: string | null) {
  return `${kind === "sale" ? "Venda" : "Proposta"} · ${code || "sem código"} · ${dateBR(date)}${buyer ? ` · ${buyer}` : ""}`;
}
