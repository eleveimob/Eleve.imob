import { insightsFor } from "@/lib/smartScanInsights";
import { MaskedInput } from "@/components/ui/masked-input";
import { supabase } from "@/integrations/supabase/client";
import { DateInput } from "@/components/ui/date-input";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CalendarDays,
  FileImage,
  FileText,
  Instagram,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
  ScanLine,
} from "lucide-react";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CepField } from "@/components/ui/cep-field";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormField, FormFooter, FormGrid, FormSection, SubmitButton, formShellClass, useFieldErrors } from "@/components/ui/form-layout";
import { mergeCepAddress, type CepAddress } from "@/lib/cep";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { fileToAvatarDataUrl } from "@/lib/image";
import { ocrImage } from "@/lib/contractScan/extract";
import { brokerFromAi, parseBrokerScreenshot, type BrokerScanResult } from "@/lib/brokerScreenshotScan";
import { aiScan, sanitizeAiFields } from "@/lib/smartScanAi";
import {
  useBrokerPrivateDetails,
  useSaveCompleteBroker,
  type BrokerPrivateInput,
} from "@/lib/brokerPrivate";
import type { Broker } from "@/lib/ranking";
import { todayBrasiliaISO } from "@/lib/format";

const CURRENT_YEAR = new Date().getFullYear();

function clean(value: string) {
  return value.trim() || null;
}

function onlyDigits(value: string) {
  return value.replace(/\D/g, "");
}

function isValidCpf(value: string) {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  const calc = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(cpf[i]) * (length + 1 - i);
    const mod = (sum * 10) % 11;
    return mod === 10 ? 0 : mod;
  };

  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Falha ao ler arquivo."));
    reader.readAsDataURL(file);
  });
}

async function imageDocumentDataUrl(file: File) {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1800;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponível.");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", 0.84);
}

function openDataDocument(dataUrl: string, fileName: string) {
  try {
    const [header, payload] = dataUrl.split(",", 2);
    const mime = /data:([^;]+)/.exec(header)?.[1] ?? "application/octet-stream";
    const bytes = atob(payload);
    const array = new Uint8Array(bytes.length);
    for (let index = 0; index < bytes.length; index += 1) array[index] = bytes.charCodeAt(index);
    const objectUrl = URL.createObjectURL(new Blob([array], { type: mime }));
    const opened = window.open(objectUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = fileName || "carteira-creci";
      anchor.click();
    }
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  } catch {
    toast.error("Não foi possível abrir o documento do CRECI.");
  }
}

export function BrokerFormDialog({
  open,
  onOpenChange,
  broker,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  broker?: Broker | null;
}) {
  const details = useBrokerPrivateDetails(broker?.id, open && Boolean(broker));
  const save = useSaveCompleteBroker();
  const { errors, fail, clear } = useFieldErrors((message) => toast.error(message));
  const lastCep = useRef<CepAddress | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [phonePrimary, setPhonePrimary] = useState("");
  const [phoneSecondary, setPhoneSecondary] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [instagram, setInstagram] = useState("");
  const [addressStreet, setAddressStreet] = useState("");
  const [addressNumber, setAddressNumber] = useState("");
  const [addressComplement, setAddressComplement] = useState("");
  const [addressNeighborhood, setAddressNeighborhood] = useState("");
  const [addressCity, setAddressCity] = useState("");
  const [addressState, setAddressState] = useState("");
  const [addressZip, setAddressZip] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankAgency, setBankAgency] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [bankCpf, setBankCpf] = useState("");
  const [creciDocument, setCreciDocument] = useState<string | null>(null);
  const [creciDocumentName, setCreciDocumentName] = useState<string | null>(null);
  const [creciDocumentMime, setCreciDocumentMime] = useState<string | null>(null);
  const [creciDocumentYear, setCreciDocumentYear] = useState<number | null>(null);
  const [processingDocument, setProcessingDocument] = useState(false);
  const [scanningScreenshot, setScanningScreenshot] = useState(false);
  const [scanStatus, setScanStatus] = useState("");
  const screenshotInput = useRef<HTMLInputElement>(null);

  const loadedDetails = details.data;

  useEffect(() => {
    if (!open) return;
    clear();
    lastCep.current = null;
    setName(broker?.name ?? "");
    setEmail(broker?.email ?? "");
    setPhoto(broker?.photo_url ?? null);

    const privateData = loadedDetails;
    setPhonePrimary(privateData?.phone_primary ?? broker?.phone ?? "");
    setPhoneSecondary(privateData?.phone_secondary ?? "");
    setBirthDate(privateData?.birth_date ?? "");
    setInstagram(privateData?.instagram ?? "");
    setAddressStreet(privateData?.address_street ?? "");
    setAddressNumber(privateData?.address_number ?? "");
    setAddressComplement(privateData?.address_complement ?? "");
    setAddressNeighborhood(privateData?.address_neighborhood ?? "");
    setAddressCity(privateData?.address_city ?? "");
    setAddressState(privateData?.address_state ?? "");
    setAddressZip(privateData?.address_zip ?? "");
    setBankName(privateData?.bank_name ?? "");
    setBankAgency(privateData?.bank_agency ?? "");
    setBankAccount(privateData?.bank_account ?? "");
    setBankCpf(privateData?.bank_cpf ?? "");
    setCreciDocument(privateData?.creci_document_data_url ?? null);
    setCreciDocumentName(privateData?.creci_document_name ?? null);
    setCreciDocumentMime(privateData?.creci_document_mime ?? null);
    setCreciDocumentYear(privateData?.creci_document_year ?? null);
  }, [open, broker?.id, broker?.name, broker?.email, broker?.phone, broker?.photo_url, loadedDetails]);

  // CEP encontrado: preenche só o que está vazio ou ainda tem o valor da busca anterior; o que a pessoa digitou fica.
  function applyCepAddress(found: CepAddress) {
    const merged = mergeCepAddress(
      { street: addressStreet, neighborhood: addressNeighborhood, city: addressCity, state: addressState },
      { street: "street", neighborhood: "neighborhood", city: "city", state: "state" },
      found,
      lastCep.current,
    );
    setAddressStreet(merged.street);
    setAddressNeighborhood(merged.neighborhood);
    setAddressCity(merged.city);
    setAddressState(merged.state.toUpperCase().slice(0, 2));
    lastCep.current = found;
  }

  const documentCurrent = useMemo(
    () => !creciDocument || creciDocumentYear === CURRENT_YEAR,
    [creciDocument, creciDocumentYear],
  );

  const scanBrokerScreenshot = useCallback(async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Cole ou envie uma imagem do cadastro do corretor.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("O print deve ter no máximo 10 MB.");
      return;
    }

    setScanningScreenshot(true);
    setScanStatus("Preparando a imagem…");
    try {
      // IA primeiro (lê a imagem direto, sem OCR); se ela não responder, o OCR local entra como reserva.
      setScanStatus("Lendo o print com IA…");
      const outcome = await aiScan<Record<string, unknown>>("broker", [file], "");
      let fields: BrokerScanResult;
      if (outcome.ok) {
        fields = brokerFromAi(sanitizeAiFields("broker", outcome.scan.fields).fields);
      } else {
        toast.info("A leitura por IA não respondeu; usei a leitura local do print.");
        fields = parseBrokerScreenshot(await ocrImage(file, setScanStatus));
      }
      let applied = 0;
      const apply = <T,>(value: T | undefined, setter: (next: T) => void) => {
        if (value == null || value === "") return;
        setter(value);
        applied += 1;
      };
      apply(fields.name, setName);
      apply(fields.email, setEmail);
      apply(fields.phonePrimary, setPhonePrimary);
      apply(fields.phoneSecondary, setPhoneSecondary);
      apply(fields.birthDate, setBirthDate);
      apply(fields.instagram, setInstagram);
      apply(fields.addressStreet, setAddressStreet);
      apply(fields.addressNumber, setAddressNumber);
      apply(fields.addressComplement, setAddressComplement);
      apply(fields.addressNeighborhood, setAddressNeighborhood);
      apply(fields.addressCity, setAddressCity);
      apply(fields.addressState, setAddressState);
      apply(fields.addressZip, setAddressZip);
      apply(fields.bankName, setBankName);
      apply(fields.bankAgency, setBankAgency);
      apply(fields.bankAccount, setBankAccount);
      apply(fields.bankCpf, setBankCpf);
      if (!applied) {
        toast.error("Não identifiquei campos suficientes no print. Use uma imagem mais nítida ou preencha manualmente.");
        return;
      }
      toast.success(`${applied} campo(s) preenchido(s). Confira os dados antes de salvar.`);
      const checks = insightsFor("broker", fields as unknown as Record<string, unknown>, outcome.ok ? outcome.scan.extras : []);
      const { data: existing } = fields.name ? await supabase.from("brokers").select("id, name") : { data: [] as Array<{ id: string; name: string }> };
      const duplicate = fields.name ? (existing ?? []).find((item) => item.id !== broker?.id && item.name.trim().toLowerCase() === fields.name!.trim().toLowerCase()) : null;
      if (duplicate) checks.unshift(`Já existe um corretor chamado "${duplicate.name}". Confira para não duplicar o cadastro.`);
      checks.slice(0, 3).forEach((note) => toast.warning(note));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível ler o print do cadastro.");
    } finally {
      setScanningScreenshot(false);
      setScanStatus("");
    }
  }, []);

  useEffect(() => {
    if (!open || broker || scanningScreenshot) return;
    const onPaste = (event: ClipboardEvent) => {
      const item = [...(event.clipboardData?.items ?? [])].find((candidate) => candidate.type.startsWith("image/"));
      const image = item?.getAsFile();
      if (!image) return;
      event.preventDefault();
      void scanBrokerScreenshot(image);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open, broker, scanningScreenshot, scanBrokerScreenshot]);

  async function onPickPhoto(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione uma imagem válida para a foto do corretor.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error("A foto de perfil deve ter no máximo 8 MB.");
      return;
    }
    try {
      setPhoto(await fileToAvatarDataUrl(file));
    } catch {
      toast.error("Não foi possível processar a foto de perfil.");
    }
  }

  async function onPickCreci(file?: File) {
    if (!file) return;
    const isPdf = file.type === "application/pdf";
    const isImage = file.type.startsWith("image/");
    if (!isPdf && !isImage) {
      toast.error("Envie uma imagem ou um PDF da carteira do CRECI.");
      return;
    }
    if (isPdf && file.size > 3 * 1024 * 1024) {
      toast.error("O PDF da carteira do CRECI deve ter no máximo 3 MB.");
      return;
    }
    if (isImage && file.size > 8 * 1024 * 1024) {
      toast.error("A imagem da carteira do CRECI deve ter no máximo 8 MB.");
      return;
    }

    setProcessingDocument(true);
    try {
      const dataUrl = isPdf ? await readFileAsDataUrl(file) : await imageDocumentDataUrl(file);
      setCreciDocument(dataUrl);
      setCreciDocumentName(isPdf ? file.name.slice(0, 180) : `${file.name.replace(/\.[^.]+$/, "").slice(0, 160)}.jpg`);
      setCreciDocumentMime(isPdf ? "application/pdf" : "image/jpeg");
      setCreciDocumentYear(CURRENT_YEAR);
      toast.success(`Carteira do CRECI marcada como documento de ${CURRENT_YEAR}.`);
    } catch {
      toast.error("Não foi possível processar o documento do CRECI.");
    } finally {
      setProcessingDocument(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    const trimmedName = name.trim();
    if (trimmedName.length < 2) return void fail("broker-name", "Informe o nome completo do corretor.");
    if (onlyDigits(phonePrimary).length < 8) return void fail("broker-phone-1", "Informe pelo menos um telefone válido para o corretor.");
    if (birthDate && new Date(`${birthDate}T12:00:00`).getTime() > Date.now()) return void fail("broker-birth", "A data de nascimento não pode estar no futuro.");
    if (bankCpf.trim() && !isValidCpf(bankCpf)) return void fail("bank-cpf", "Informe um CPF bancário válido.");
    if (creciDocument && !documentCurrent) {
      toast.error(`A carteira do CRECI cadastrada é de ${creciDocumentYear ?? "outro ano"}. Substitua pelo documento de ${CURRENT_YEAR}.`);
      return;
    }

    const privateValues: BrokerPrivateInput = {
      phone_primary: phonePrimary.trim().slice(0, 40),
      phone_secondary: clean(phoneSecondary)?.slice(0, 40) ?? null,
      birth_date: clean(birthDate),
      instagram: clean(instagram)?.slice(0, 160) ?? null,
      address_street: clean(addressStreet)?.slice(0, 180) ?? null,
      address_number: clean(addressNumber)?.slice(0, 30) ?? null,
      address_complement: clean(addressComplement)?.slice(0, 120) ?? null,
      address_neighborhood: clean(addressNeighborhood)?.slice(0, 120) ?? null,
      address_city: clean(addressCity)?.slice(0, 120) ?? null,
      address_state: clean(addressState)?.toUpperCase().slice(0, 2) ?? null,
      address_zip: clean(addressZip)?.slice(0, 20) ?? null,
      bank_name: clean(bankName)?.slice(0, 120) ?? null,
      bank_agency: clean(bankAgency)?.slice(0, 40) ?? null,
      bank_account: clean(bankAccount)?.slice(0, 60) ?? null,
      bank_cpf: clean(bankCpf)?.slice(0, 20) ?? null,
      creci_document_data_url: creciDocument,
      creci_document_name: creciDocumentName,
      creci_document_mime: creciDocumentMime,
      creci_document_year: creciDocument ? CURRENT_YEAR : null,
    };

    try {
      await save.mutateAsync({
        ...(broker ? { id: broker.id } : {}),
        public: {
          name: trimmedName.slice(0, 120),
          email: clean(email)?.slice(0, 255) ?? null,
          photo_url: photo,
        },
        private: privateValues,
      });
      toast.success(broker ? "Cadastro do corretor atualizado." : "Corretor cadastrado com sucesso.");
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o cadastro do corretor.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !save.isPending && onOpenChange(next)}>
      <FormDialogContent size="xl">
        <FormDialogHeader
          eyebrow={<><ShieldCheck className="size-3.5" /> Dados exclusivos do gestor</>}
          title={broker ? "Editar corretor" : "Novo corretor"}
          description="Dados pessoais, bancários, endereço, nascimento e carteira do CRECI ficam disponíveis somente na conta do gestor."
        />
        <form onSubmit={submit} noValidate className={formShellClass}>
          <FormBody className="space-y-8">
            {broker && details.isLoading ? (
              <div role="status" className="flex items-center gap-2 rounded-2xl border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> Carregando dados privados do corretor…
              </div>
            ) : null}

            {!broker ? (
              <section className="rounded-2xl border border-accent/30 bg-gradient-to-br from-accent/[0.08] to-transparent p-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-black text-foreground"><ScanLine className="size-4 text-accent" /> Preencher a partir de print</p>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">Cole um print com <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-semibold text-foreground">Ctrl + V</kbd> ou envie uma imagem. A leitura acontece neste navegador e preenche somente os campos identificados; revise antes de salvar.</p>
                    <p role="status" className={cn("text-xs font-bold text-accent", scanningScreenshot && scanStatus ? "mt-2" : "sr-only")}>{scanningScreenshot && scanStatus ? scanStatus : ""}</p>
                  </div>
                  <Button type="button" variant="outline" className="min-h-11 shrink-0 sm:min-h-10" disabled={scanningScreenshot} onClick={() => screenshotInput.current?.click()}>
                    {scanningScreenshot ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Upload className="size-4" />}
                    {scanningScreenshot ? "Lendo print…" : "Enviar print"}
                  </Button>
                  <input ref={screenshotInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Enviar print do cadastro" onChange={(event) => { void scanBrokerScreenshot(event.target.files?.[0]); event.currentTarget.value = ""; }} />
                </div>
              </section>
            ) : null}

            <FormSection title="Identificação e contato" description="Foto de perfil, contato profissional e data de nascimento.">
              <div className="grid gap-5 md:grid-cols-[11rem_minmax(0,1fr)]">
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/30 p-4 text-center">
                  <BrokerAvatar name={name || "Corretor"} photoUrl={photo} className="size-24 border-4 border-card shadow-md" />
                  <label htmlFor="broker-photo" className="mt-4 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground hover:opacity-90 focus-within:ring-2 focus-within:ring-ring sm:min-h-9">
                    <Upload className="size-3.5" /> {photo ? "Trocar foto" : "Adicionar foto"}
                  </label>
                  <input id="broker-photo" type="file" accept="image/*" className="sr-only" onChange={(event) => void onPickPhoto(event.target.files?.[0])} />
                  {photo ? (
                    <button type="button" onClick={() => setPhoto(null)} className="mt-2 min-h-11 px-2 text-xs font-semibold text-muted-foreground hover:text-destructive sm:min-h-8">Remover foto</button>
                  ) : null}
                </div>

                <FormGrid>
                  <FormField label="Nome completo" htmlFor="broker-name" required error={errors["broker-name"]} span="full">
                    <Input id="broker-name" value={name} onChange={(event) => { setName(event.target.value); clear("broker-name"); }} maxLength={120} autoComplete="off" aria-invalid={errors["broker-name"] ? true : undefined} />
                  </FormField>
                  <FormField label="E-mail" htmlFor="broker-email" optional error={errors["broker-email"]}>
                    <Input id="broker-email" type="email" inputMode="email" value={email} onChange={(event) => { setEmail(event.target.value); clear("broker-email"); }} maxLength={255} autoComplete="off" placeholder="nome@exemplo.com" />
                  </FormField>
                  <FormField label="Data de nascimento" htmlFor="broker-birth" optional error={errors["broker-birth"]}>
                    <DateInput id="broker-birth" value={birthDate} onValueChange={(event) => { setBirthDate(event); clear("broker-birth"); }} max={todayBrasiliaISO()} />
                  </FormField>
                  <FormField label="Telefone principal" htmlFor="broker-phone-1" required error={errors["broker-phone-1"]}>
                    <MaskedInput id="broker-phone-1" kind="phone" value={phonePrimary} onValueChange={(value) => { setPhonePrimary(value); clear("broker-phone-1"); }} />
                  </FormField>
                  <FormField label="Segundo telefone" htmlFor="broker-phone-2" optional>
                    <MaskedInput id="broker-phone-2" kind="phone" value={phoneSecondary} onValueChange={setPhoneSecondary} />
                  </FormField>
                  <FormField label="Instagram" htmlFor="broker-instagram" optional span="full">
                    <div className="relative">
                      <Instagram className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input id="broker-instagram" value={instagram} onChange={(event) => setInstagram(event.target.value)} maxLength={160} placeholder="@usuario ou link do perfil" className="pl-10" />
                    </div>
                  </FormField>
                </FormGrid>
              </div>
            </FormSection>

            <FormSection title="Endereço" description="Endereço residencial completo do corretor, visível somente ao gestor. Digite o CEP para preencher rua, bairro, cidade e estado.">
              <FormGrid cols={4}>
                <FormField label="CEP" htmlFor="address-zip" optional>
                  <CepField id="address-zip" value={addressZip} onValueChange={setAddressZip} onAddress={applyCepAddress} />
                </FormField>
                <FormField label="Rua / Avenida" htmlFor="address-street" optional className="sm:col-span-2 lg:col-span-3">
                  <Input id="address-street" value={addressStreet} onChange={(event) => setAddressStreet(event.target.value)} maxLength={180} autoComplete="off" />
                </FormField>
                <FormField label="Número" htmlFor="address-number" optional>
                  <Input id="address-number" value={addressNumber} onChange={(event) => setAddressNumber(event.target.value)} maxLength={30} autoComplete="off" />
                </FormField>
                <FormField label="Complemento" htmlFor="address-complement" optional className="lg:col-span-3">
                  <Input id="address-complement" value={addressComplement} onChange={(event) => setAddressComplement(event.target.value)} maxLength={120} autoComplete="off" />
                </FormField>
                <FormField label="Bairro" htmlFor="address-neighborhood" optional className="lg:col-span-2">
                  <Input id="address-neighborhood" value={addressNeighborhood} onChange={(event) => setAddressNeighborhood(event.target.value)} maxLength={120} autoComplete="off" />
                </FormField>
                <FormField label="Cidade" htmlFor="address-city" optional>
                  <Input id="address-city" value={addressCity} onChange={(event) => setAddressCity(event.target.value)} maxLength={120} autoComplete="off" />
                </FormField>
                <FormField label="Estado" htmlFor="address-state" optional>
                  <Input id="address-state" value={addressState} onChange={(event) => setAddressState(event.target.value.toUpperCase().slice(0, 2))} maxLength={2} placeholder="SP" className="uppercase" autoComplete="off" />
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title="Conta bancária" description="Dados utilizados para conferência dos repasses financeiros do corretor.">
              <FormGrid cols={4}>
                <FormField label="Banco" htmlFor="bank-name" optional className="lg:col-span-2">
                  <Input id="bank-name" value={bankName} onChange={(event) => setBankName(event.target.value)} maxLength={120} placeholder="Nome ou código do banco" autoComplete="off" />
                </FormField>
                <FormField label="Agência" htmlFor="bank-agency" optional>
                  <Input id="bank-agency" value={bankAgency} onChange={(event) => setBankAgency(event.target.value)} maxLength={40} inputMode="numeric" autoComplete="off" />
                </FormField>
                <FormField label="Número da conta" htmlFor="bank-account" optional>
                  <Input id="bank-account" value={bankAccount} onChange={(event) => setBankAccount(event.target.value)} maxLength={60} autoComplete="off" />
                </FormField>
                <FormField label="CPF do titular" htmlFor="bank-cpf" optional error={errors["bank-cpf"]} className="sm:col-span-2 lg:col-span-2">
                  <MaskedInput id="bank-cpf" kind="cpf" value={bankCpf} onValueChange={(value) => { setBankCpf(value); clear("bank-cpf"); }} />
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title="Carteira do CRECI" description={`Envie foto ou PDF da carteira atualizada. O sistema aceita como vigente apenas documento de ${CURRENT_YEAR}.`}>
              <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex min-w-0 items-center gap-4">
                    <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-2xl", creciDocument ? (documentCurrent ? "bg-success/15 text-success" : "bg-warning/20 text-foreground") : "bg-muted text-muted-foreground")}>
                      {creciDocumentMime === "application/pdf" ? <FileText className="size-5" /> : <FileImage className="size-5" />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-foreground" title={creciDocumentName ?? undefined}>{creciDocumentName ?? "Nenhum documento enviado"}</p>
                      {creciDocument ? (
                        <p className={cn("mt-1 text-xs font-bold", documentCurrent ? "text-success" : "text-foreground")}>
                          {documentCurrent ? `Documento vigente · ${CURRENT_YEAR}` : `Documento desatualizado · ${creciDocumentYear ?? "ano não informado"}`}
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-muted-foreground">Imagem até 8 MB ou PDF até 3 MB.</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {creciDocument ? (
                      <Button type="button" variant="outline" className="min-h-11 sm:min-h-10" onClick={() => openDataDocument(creciDocument, creciDocumentName ?? "carteira-creci")}>
                        <FileText className="size-4" /> Visualizar
                      </Button>
                    ) : null}
                    <label htmlFor="creci-document" className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:opacity-90 focus-within:ring-2 focus-within:ring-ring sm:min-h-10">
                      {processingDocument ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Upload className="size-4" />}
                      {creciDocument ? "Substituir" : "Enviar documento"}
                    </label>
                    <input
                      id="creci-document"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="sr-only"
                      disabled={processingDocument}
                      onChange={(event) => {
                        void onPickCreci(event.target.files?.[0]);
                        event.currentTarget.value = "";
                      }}
                    />
                    {creciDocument ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-11 text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:size-10"
                        aria-label="Remover documento do CRECI"
                        onClick={() => {
                          setCreciDocument(null);
                          setCreciDocumentName(null);
                          setCreciDocumentMime(null);
                          setCreciDocumentYear(null);
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
                  <CalendarDays className="mt-0.5 size-3.5 shrink-0 text-accent" />
                  Ao substituir a carteira, o sistema registra automaticamente o ano vigente ({CURRENT_YEAR}). Documentos de anos anteriores são sinalizados como desatualizados e precisam ser substituídos antes de salvar novas alterações.
                </div>
              </div>
            </FormSection>
          </FormBody>

          <FormFooter status={save.isPending ? "Salvando o cadastro…" : processingDocument ? "Processando o documento…" : null}>
            <CancelButton disabled={save.isPending || processingDocument} onClick={() => onOpenChange(false)} />
            <SubmitButton pending={save.isPending} disabled={processingDocument || onlyDigits(phonePrimary).length < 8}>
              <ShieldCheck className="size-4" />
              {broker ? "Salvar alterações" : "Cadastrar corretor"}
            </SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}
