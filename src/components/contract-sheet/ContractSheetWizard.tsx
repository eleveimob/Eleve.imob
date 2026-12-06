// Assistente da "Ficha de elaboração de contrato": 7 passos, salvamento automático, Smart Scan por parte,
// consulta da inscrição municipal e geração de PDF e Word fiéis ao modelo.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentAccess } from "@/lib/management";
import { fichaValuesFromResult } from "@/lib/geosiapFicha";
import { useExtractGeoSiap } from "@/lib/geosiap";
import { createBlankParty, normalizeSheet, requiredProblems } from "@/lib/contractSheet/blank";
import { SIGNERS, sheetDownloadName } from "@/lib/contractSheet/config";
import {
  buildPaymentText,
  checkPayment,
  commissionValue,
  formatBRL,
} from "@/lib/contractSheet/payment";
import {
  SHEETS_KEY,
  deleteSheetFile,
  loadSheet,
  saveSheet,
  sheetKey,
  useSheet,
  type SheetFile,
} from "@/lib/contractSheet/store";
import type {
  CommissionPayment,
  ContractSheet,
  Installment,
  PaymentCondition,
} from "@/lib/contractSheet/types";
import { maskCpfOuCnpj } from "@/lib/contractSheet/validators";
import { cn } from "@/lib/utils";
import { PartyEditor } from "./PartyEditor";
import {
  AddressFields,
  DateField,
  Field,
  MoneyField,
  PercentField,
  SelectField,
  TextField,
} from "./fields";

const STEPS = [
  "Negócio",
  "Vendedores",
  "Dados bancários",
  "Compradores",
  "Imóvel",
  "Condições e pagamento",
  "Revisão e geração",
] as const;

const CONDITIONS: Array<{ value: PaymentCondition; label: string }> = [
  { value: "vista", label: "À vista" },
  { value: "financiado", label: "Financiado" },
  { value: "permuta", label: "Permuta" },
];
const COMMISSION: Array<{ value: CommissionPayment; label: string }> = [
  { value: "assinatura_contrato_imobiliario", label: "Assinatura do contrato imobiliário" },
  { value: "assinatura_contrato_bancario", label: "Assinatura do contrato bancário" },
  { value: "escritura", label: "Escritura" },
];

type Flags = Record<string, { paths: string[] }>;
const pathsOf = (flags: Flags, id: string) => flags[id]?.paths ?? [];
const uid = () => crypto.randomUUID();

const download = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

export function ContractSheetWizard({
  sheetId,
  onClose,
}: {
  sheetId: string;
  onClose: () => void;
}) {
  const query = useSheet(sheetId);
  const queryClient = useQueryClient();
  const access = useCurrentAccess();
  const [sheet, setSheet] = useState<ContractSheet | null>(null);
  const [files, setFiles] = useState<SheetFile[]>([]);
  const [flags, setFlags] = useState<Flags>({});
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<"salvo" | "salvando" | "erro">("salvo");
  const [generating, setGenerating] = useState<"pdf" | "docx" | null>(null);
  const dirty = useRef(false);
  const latest = useRef<{ sheet: ContractSheet | null; flags: Flags }>({ sheet: null, flags: {} });

  // Carrega uma vez. Depois disso a cópia local é a fonte (o salvamento automático grava por cima).
  useEffect(() => {
    // Só semeia com dados buscados agora (nunca com o cache de uma abertura anterior, que regravaria dados velhos).
    if (query.data && !sheet && query.isFetchedAfterMount && !query.isFetching) {
      setSheet(normalizeSheet(query.data.sheet, uid));
      dirty.current = !query.data.sheet.sellers.length || !query.data.sheet.buyers.length;
      setFiles(query.data.files);
      setFlags(query.data.reviewFlags as unknown as Flags);
    }
  }, [query.data, query.isFetchedAfterMount, query.isFetching, sheet]);
  latest.current = { sheet, flags };

  const persist = useCallback(async (): Promise<boolean> => {
    const { sheet: current, flags: currentFlags } = latest.current;
    if (!current) return false;
    setStatus("salvando");
    try {
      await saveSheet({ sheet: current, reviewFlags: currentFlags });
      dirty.current = false;
      setStatus("salvo");
      void queryClient.invalidateQueries({ queryKey: SHEETS_KEY });
      return true;
    } catch (error) {
      setStatus("erro");
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a ficha.");
      return false;
    }
  }, [queryClient]);

  // Salvamento automático: 1,5 s depois da última alteração.
  useEffect(() => {
    if (!sheet || !dirty.current) return;
    const timer = setTimeout(() => void persist(), 1500);
    return () => clearTimeout(timer);
  }, [sheet, flags, persist]);

  // Fechar a janela (X, Esc, clique fora) não pode perder o que foi digitado: grava ao desmontar e avisa ao sair da página.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current) {
        event.preventDefault();
        void saveSheet({ sheet: latest.current.sheet!, reviewFlags: latest.current.flags }).catch(
          () => undefined,
        );
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      const { sheet: pending, flags: pendingFlags } = latest.current;
      if (dirty.current && pending) {
        void saveSheet({ sheet: pending, reviewFlags: pendingFlags }).catch(() => undefined);
      }
      queryClient.removeQueries({ queryKey: sheetKey(sheetId) });
      void queryClient.invalidateQueries({ queryKey: SHEETS_KEY });
    };
  }, [queryClient, sheetId]);

  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [step]);

  const update = useCallback((next: (current: ContractSheet) => ContractSheet) => {
    dirty.current = true;
    setSheet((current) => (current ? next(current) : current));
  }, []);

  const refreshFiles = useCallback(async () => {
    const fresh = await loadSheet(sheetId);
    if (fresh) setFiles(fresh.files);
    void queryClient.invalidateQueries({ queryKey: sheetKey(sheetId) });
  }, [queryClient, sheetId]);

  const geo = useExtractGeoSiap(access.data?.userId || null);
  const [inscricao, setInscricao] = useState("");
  const [geoProposals, setGeoProposals] = useState<
    Array<{ label: string; current: string; proposed: string; apply: () => void }>
  >([]);

  const problems = useMemo(() => (sheet ? requiredProblems(sheet) : []), [sheet]);
  const paymentWarnings = useMemo(() => (sheet ? checkPayment(sheet.payment) : []), [sheet]);

  if (query.isError)
    return <p className="p-6 text-sm text-destructive">Não foi possível abrir a ficha.</p>;
  if (!sheet)
    return (
      <p className="p-6 text-sm text-muted-foreground">
        <Loader2 className="mr-2 inline size-4 animate-spin" />
        Abrindo a ficha…
      </p>
    );

  const setDeal = (patch: Partial<ContractSheet["deal"]>) =>
    update((s) => ({ ...s, deal: { ...s.deal, ...patch } }));
  const setProperty = (patch: Partial<ContractSheet["property"]>) =>
    update((s) => ({ ...s, property: { ...s.property, ...patch } }));
  const setPayment = (patch: Partial<ContractSheet["payment"]>) =>
    update((s) => ({ ...s, payment: { ...s.payment, ...patch } }));
  const setBank = (patch: Partial<ContractSheet["bank"]>) =>
    update((s) => ({ ...s, bank: { ...s.bank, ...patch } }));

  const listKey = (role: "vendedor" | "comprador") => (role === "vendedor" ? "sellers" : "buyers");
  const setParty = (
    role: "vendedor" | "comprador",
    id: string,
    party: ContractSheet["sellers"][number],
  ) =>
    update((s) => ({
      ...s,
      [listKey(role)]: s[listKey(role)].map((item) => (item.id === id ? party : item)),
    }));
  const addParty = (role: "vendedor" | "comprador") =>
    update((s) =>
      s[listKey(role)].length >= 40
        ? s
        : { ...s, [listKey(role)]: [...s[listKey(role)], createBlankParty(role, uid())] },
    );
  const removeParty = (role: "vendedor" | "comprador", id: string) => {
    const party = sheet[listKey(role)].find((item) => item.id === id);
    if (
      party &&
      (party.name || party.cpf) &&
      !window.confirm("Remover esta parte? Os dados e os documentos enviados dela serão apagados.")
    )
      return;
    update((s) => ({ ...s, [listKey(role)]: s[listKey(role)].filter((item) => item.id !== id) }));
    // Os documentos da parte saem junto (bucket e linha): nada fica escondido sem como ver ou apagar.
    const orphans = files.filter((file) => file.partyId === id);
    if (orphans.length) {
      void Promise.all(orphans.map((file) => deleteSheetFile(file).catch(() => undefined))).then(
        () => refreshFiles(),
      );
    }
  };
  const moveParty = (role: "vendedor" | "comprador", index: number, direction: -1 | 1) =>
    update((s) => {
      const list = [...s[listKey(role)]];
      const target = index + direction;
      if (target < 0 || target >= list.length) return s;
      [list[index], list[target]] = [list[target], list[index]];
      return { ...s, [listKey(role)]: list };
    });

  const renderParties = (role: "vendedor" | "comprador") => {
    const list = sheet[listKey(role)];
    return (
      <div className="grid gap-4">
        {list.map((party, index) => (
          <PartyEditor
            key={party.id}
            party={party}
            index={index}
            total={list.length}
            sheetId={sheet.id}
            files={files.filter((file) => file.partyId === party.id)}
            reviewPaths={pathsOf(flags, party.id)}
            firstAddressSource={index > 0 && list[0].address.street ? list[0] : null}
            ensureSaved={async () => {
              if (!(await persist()))
                throw new Error("Não foi possível salvar a ficha antes de enviar o documento.");
            }}
            onFilesChanged={() => void refreshFiles()}
            onChange={(next) => setParty(role, party.id, next)}
            onUpdate={(change) =>
              update((s) => ({
                ...s,
                [listKey(role)]: s[listKey(role)].map((item) =>
                  item.id === party.id ? change(item) : item,
                ),
              }))
            }
            onReview={(paths) => {
              dirty.current = true;
              setFlags((current) => ({ ...current, [party.id]: { paths } }));
            }}
            onRemove={() => removeParty(role, party.id)}
            onMove={(direction) => moveParty(role, index, direction)}
          />
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() => addParty(role)}
          data-testid={`add-${role}`}
        >
          <Plus className="size-4" /> Adicionar {role === "vendedor" ? "vendedor" : "comprador"}
        </Button>
      </div>
    );
  };

  async function consultInscricao() {
    const digits = inscricao.replace(/\D/g, "");
    if (digits.length < 6) {
      toast.error("Digite a inscrição municipal completa.");
      return;
    }
    try {
      const result = await geo.mutateAsync({
        inscricao: digits,
        ano: String(new Date().getFullYear()),
        incluirItbi: false,
      });
      if (!result.ok) {
        toast.error(result.erro);
        return;
      }
      const values = fichaValuesFromResult(result);
      const found = result.certidao.destaque;
      const addressField =
        result.certidao.campos
          .find((campo) => /endere|logradouro/i.test(campo.rotulo))
          ?.valor?.trim() ?? "";
      const wanted: Array<[string, string, string, (v: string) => void]> = [
        [
          "Inscrição municipal",
          sheet!.property.municipalInscription,
          result.inscricao,
          (v) => setProperty({ municipalInscription: v }),
        ],
        [
          "Matrícula",
          sheet!.property.registrationNumber,
          values.matricula ?? "",
          (v) => setProperty({ registrationNumber: v }),
        ],
        [
          "Área do terreno",
          sheet!.property.landArea,
          found.areaTerreno ?? "",
          (v) => setProperty({ landArea: v }),
        ],
        [
          "Área construída",
          sheet!.property.builtArea,
          found.areaConstruida ?? "",
          (v) => setProperty({ builtArea: v }),
        ],
        [
          "Rua",
          sheet!.property.address.street,
          addressField,
          (v) =>
            update((s) => ({
              ...s,
              property: { ...s.property, address: { ...s.property.address, street: v } },
            })),
        ],
      ];
      const pending: typeof geoProposals = [];
      let filled = 0;
      for (const [label, current, proposed, apply] of wanted) {
        if (!proposed) continue;
        if (!current.trim()) {
          apply(proposed);
          filled += 1;
        } else if (current.trim() !== proposed)
          pending.push({ label, current, proposed, apply: () => apply(proposed) });
      }
      setGeoProposals(pending);
      toast.success(
        filled
          ? `${filled} campos do imóvel preenchidos pela Prefeitura. Confira.`
          : "Consulta feita. Nada vazio para preencher.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível consultar a Prefeitura.",
      );
    }
  }

  async function generate(kind: "pdf" | "docx") {
    if (!sheet) return;
    setGenerating(kind);
    try {
      await persist();
      const name = sheetDownloadName(sheet);
      if (kind === "pdf") {
        const [{ buildSheetPdf }, { SHEET_LOGO_DATA_URL }] = await Promise.all([
          import("@/lib/contractSheet/pdf"),
          import("@/lib/contractSheet/logo"),
        ]);
        download(
          buildSheetPdf(sheet, [...SIGNERS], SHEET_LOGO_DATA_URL).output("blob"),
          `${name}.pdf`,
        );
      } else {
        const { buildSheetDocx } = await import("@/lib/contractSheet/docx");
        const response = await fetch("/documentos/ficha-de-elaboracao-de-contrato.docx");
        if (!response.ok) throw new Error("Modelo do Word indisponível.");
        const bytes = await buildSheetDocx(sheet, [...SIGNERS], await response.arrayBuffer());
        download(
          new Blob([bytes as BlobPart], {
            type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          }),
          `${name}.docx`,
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o arquivo.");
    } finally {
      setGenerating(null);
    }
  }

  async function finalize() {
    update((s) => ({ ...s, status: "finalizada" }));
    setTimeout(() => void persist(), 50);
    toast.success("Ficha finalizada. Ela continua editável pela lista.");
  }

  const toggle = <T extends string>(list: T[], value: T): T[] =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  const plan = sheet.payment;
  const commission = commissionValue(sheet.deal.agreedValue, sheet.deal.commissionPercent);

  const setInstallments = (installments: Installment[]) => setPayment({ installments });

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="contract-wizard">
      <nav aria-label="Passos" className="flex gap-1 overflow-x-auto border-b px-3 py-2">
        {STEPS.map((label, index) => (
          <button
            key={label}
            type="button"
            onClick={() => setStep(index)}
            data-testid={`step-${index}`}
            aria-current={index === step ? "step" : undefined}
            className={cn(
              "shrink-0 rounded-full px-3 py-1.5 text-xs font-bold",
              index === step ? "bg-accent text-white" : "bg-muted text-muted-foreground",
            )}
          >
            {index + 1}. {label}
          </button>
        ))}
      </nav>

      <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
        {step === 0 ? (
          <section className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Corretor"
              value={sheet.deal.broker}
              onChange={(broker) => setDeal({ broker })}
            />
            <TextField
              label="Captador"
              value={sheet.deal.captor}
              onChange={(captor) => setDeal({ captor })}
            />
            <TextField
              label="Código do imóvel"
              value={sheet.deal.propertyCode}
              onChange={(propertyCode) => setDeal({ propertyCode })}
              maxLength={40}
              testId="property-code"
            />
            <TextField
              label="Gerente"
              value={sheet.deal.manager}
              onChange={(manager) => setDeal({ manager })}
            />
            <MoneyField
              label="Valor negociado"
              value={sheet.deal.agreedValue}
              onChange={(agreedValue) => setDeal({ agreedValue })}
            />
            <PercentField
              label="Comissão"
              value={sheet.deal.commissionPercent}
              onChange={(commissionPercent) => setDeal({ commissionPercent })}
            />
            <DateField
              label="Data da ficha"
              value={sheet.sheetDate}
              onChange={(sheetDate) => update((s) => ({ ...s, sheetDate }))}
            />
            <TextField
              label="Nº de controle"
              value={sheet.controlNumber}
              onChange={(controlNumber) => update((s) => ({ ...s, controlNumber }))}
              maxLength={40}
            />
            {commission != null && sheet.deal.agreedValue ? (
              <p className="text-sm text-muted-foreground sm:col-span-2">
                Comissão calculada: <strong>{formatBRL(commission)}</strong>
              </p>
            ) : null}
          </section>
        ) : null}

        {step === 1 ? renderParties("vendedor") : null}

        {step === 2 ? (
          <section className="grid gap-3 sm:grid-cols-2">
            <p className="text-sm text-muted-foreground sm:col-span-2">
              Conta onde o vendedor receberá. Confira com o comprovante; a ficha não valida o banco.
            </p>
            <TextField
              label="Banco"
              value={sheet.bank.bank}
              onChange={(bank) => setBank({ bank })}
            />
            <TextField
              label="Agência"
              value={sheet.bank.agency}
              onChange={(agency) => setBank({ agency })}
              maxLength={20}
            />
            <TextField
              label="Conta"
              value={sheet.bank.account}
              onChange={(account) => setBank({ account })}
              maxLength={30}
            />
            <TextField
              label="Titular"
              value={sheet.bank.holderName}
              onChange={(holderName) => setBank({ holderName })}
            />
            <TextField
              label="CPF/CNPJ do titular"
              value={sheet.bank.holderDocument}
              onChange={(holderDocument) => setBank({ holderDocument })}
              mask={maskCpfOuCnpj}
              inputMode="numeric"
            />
          </section>
        ) : null}

        {step === 3 ? renderParties("comprador") : null}

        {step === 4 ? (
          <section className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-dashed border-accent/50 bg-accent/5 p-3 sm:col-span-2">
              <Field
                label="Inscrição municipal"
                hint="Consulta a Prefeitura e preenche matrícula, áreas e endereço. Só campos vazios são preenchidos; o resto vira pergunta."
              >
                <div className="flex gap-2">
                  <Input
                    value={inscricao}
                    onChange={(event) => setInscricao(event.target.value)}
                    inputMode="numeric"
                    placeholder="Número da inscrição"
                    data-testid="inscricao"
                  />
                  <Button
                    type="button"
                    onClick={() => void consultInscricao()}
                    disabled={geo.isPending}
                  >
                    {geo.isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Search className="size-4" />
                    )}{" "}
                    Consultar
                  </Button>
                </div>
              </Field>
              {geoProposals.length ? (
                <ul className="mt-3 grid gap-2 text-sm" data-testid="geo-proposals">
                  {geoProposals.map((proposal) => (
                    <li key={proposal.label} className="flex flex-wrap items-center gap-2">
                      <strong>{proposal.label}:</strong>
                      <span className="text-muted-foreground line-through">{proposal.current}</span>
                      <span>→ {proposal.proposed}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          proposal.apply();
                          setGeoProposals((list) => list.filter((item) => item !== proposal));
                        }}
                      >
                        Usar da Prefeitura
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setGeoProposals((list) => list.filter((item) => item !== proposal))
                        }
                      >
                        Manter o meu
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <TextField
              label="Matrícula"
              value={sheet.property.registrationNumber}
              onChange={(registrationNumber) => setProperty({ registrationNumber })}
              maxLength={40}
            />
            <TextField
              label="Inscrição municipal (ficha)"
              value={sheet.property.municipalInscription}
              onChange={(municipalInscription) => setProperty({ municipalInscription })}
              maxLength={40}
            />
            <TextField
              label="Área do terreno"
              value={sheet.property.landArea}
              onChange={(landArea) => setProperty({ landArea })}
              maxLength={40}
            />
            <TextField
              label="Área construída"
              value={sheet.property.builtArea}
              onChange={(builtArea) => setProperty({ builtArea })}
              maxLength={40}
            />
            <TextField
              label="Tipo do imóvel"
              value={sheet.property.propertyType}
              onChange={(propertyType) => setProperty({ propertyType })}
            />
            <TextField
              label="Cartório de registro"
              value={sheet.property.registryOffice}
              onChange={(registryOffice) => setProperty({ registryOffice })}
            />
            <DateField
              label="Prazo de entrega do registro"
              value={sheet.property.deliveryDeadlineRegistry}
              onChange={(deliveryDeadlineRegistry) => setProperty({ deliveryDeadlineRegistry })}
            />
            <DateField
              label="Prazo da construção"
              value={sheet.property.constructionDeadline}
              onChange={(constructionDeadline) => setProperty({ constructionDeadline })}
            />
            <div className="sm:col-span-2">
              <h4 className="mb-2 text-sm font-black">Endereço do imóvel</h4>
              <PropertyAddress sheet={sheet} onChange={(address) => setProperty({ address })} />
            </div>
            <Field label="Ônus, ocupação e observações do imóvel" className="sm:col-span-2">
              <Textarea
                value={sheet.property.encumbrances}
                onChange={(event) => setProperty({ encumbrances: event.target.value })}
                maxLength={2000}
                rows={3}
              />
            </Field>
          </section>
        ) : null}

        {step === 5 ? (
          <section className="grid gap-4">
            <fieldset className="grid gap-2">
              <legend className="text-sm font-black">Condição de pagamento</legend>
              <div className="flex flex-wrap gap-3">
                {CONDITIONS.map((item) => (
                  <label key={item.value} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={sheet.conditions.includes(item.value)}
                      onChange={() =>
                        update((s) => ({ ...s, conditions: toggle(s.conditions, item.value) }))
                      }
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="grid gap-2">
              <legend className="text-sm font-black">Comissão paga na</legend>
              <div className="flex flex-wrap gap-3">
                {COMMISSION.map((item) => (
                  <label key={item.value} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={sheet.commissionPayment.includes(item.value)}
                      onChange={() =>
                        update((s) => ({
                          ...s,
                          commissionPayment: toggle(s.commissionPayment, item.value),
                        }))
                      }
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-3">
              <MoneyField
                label="Valor total"
                value={plan.total}
                onChange={(total) => setPayment({ total })}
              />
              <MoneyField
                label="Entrada"
                value={plan.down}
                onChange={(down) => setPayment({ down })}
              />
              <MoneyField
                label="Restante"
                value={plan.remaining}
                onChange={(remaining) => setPayment({ remaining })}
              />
              <MoneyField
                label="Arras / sinal"
                value={plan.earnest}
                onChange={(earnest) => setPayment({ earnest })}
              />
              <TextField
                label="Banco do financiamento"
                value={plan.financedBank}
                onChange={(financedBank) => setPayment({ financedBank })}
              />
              <MoneyField
                label="Valor financiado"
                value={plan.financedAmount}
                onChange={(financedAmount) => setPayment({ financedAmount })}
              />
              <SelectField
                label="Cláusula resolutiva"
                value={plan.resolutiveClause == null ? "" : plan.resolutiveClause ? "sim" : "nao"}
                options={[
                  { value: "sim", label: "Sim" },
                  { value: "nao", label: "Não" },
                ]}
                onChange={(value) =>
                  setPayment({ resolutiveClause: value === "" ? null : value === "sim" })
                }
              />
            </div>
            {sheet.conditions.includes("permuta") ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label="Imóvel/bem da permuta"
                  value={plan.exchange?.description ?? ""}
                  onChange={(description) =>
                    setPayment({ exchange: { description, value: plan.exchange?.value ?? 0 } })
                  }
                />
                <MoneyField
                  label="Valor da permuta"
                  value={plan.exchange?.value ?? 0}
                  onChange={(value) =>
                    setPayment({
                      exchange: { description: plan.exchange?.description ?? "", value },
                    })
                  }
                />
              </div>
            ) : null}
            <div className="grid gap-2">
              <h4 className="text-sm font-black">Parcelas</h4>
              {plan.installments.map((installment, index) => (
                <div key={index} className="grid grid-cols-[2.5rem_1fr_1fr_auto] items-end gap-2">
                  <span className="pb-2 text-sm font-bold">{installment.number}</span>
                  <MoneyField
                    label="Valor"
                    value={installment.amount}
                    onChange={(amount) =>
                      setInstallments(
                        plan.installments.map((item, i) =>
                          i === index ? { ...item, amount } : item,
                        ),
                      )
                    }
                  />
                  <DateField
                    label="Vencimento"
                    value={installment.date}
                    onChange={(date) =>
                      setInstallments(
                        plan.installments.map((item, i) =>
                          i === index ? { ...item, date } : item,
                        ),
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Remover parcela ${installment.number}`}
                    onClick={() =>
                      setInstallments(
                        plan.installments
                          .filter((_, i) => i !== index)
                          .map((item, i) => ({ ...item, number: i + 1 })),
                      )
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                disabled={plan.installments.length >= 360}
                onClick={() =>
                  setInstallments([
                    ...plan.installments,
                    { number: plan.installments.length + 1, amount: 0, date: "" },
                  ])
                }
              >
                <Plus className="size-4" /> Adicionar parcela
              </Button>
            </div>
            <div className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-black">Texto ENTRADA / RESTANTE</h4>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    update((s) => ({ ...s, paymentText: buildPaymentText(s.payment) }))
                  }
                  data-testid="regen-payment"
                >
                  Gerar dos campos
                </Button>
              </div>
              <Field label="Entrada">
                <Textarea
                  rows={3}
                  maxLength={2000}
                  value={sheet.paymentText.entry}
                  onChange={(event) =>
                    update((s) => ({
                      ...s,
                      paymentText: { ...s.paymentText, entry: event.target.value },
                    }))
                  }
                />
              </Field>
              <Field label="Restante">
                <Textarea
                  rows={3}
                  maxLength={2000}
                  value={sheet.paymentText.remaining}
                  onChange={(event) =>
                    update((s) => ({
                      ...s,
                      paymentText: { ...s.paymentText, remaining: event.target.value },
                    }))
                  }
                />
              </Field>
              {paymentWarnings.length ? (
                <ul
                  className="grid gap-1 rounded-lg bg-accent/10 p-2 text-xs font-medium"
                  data-testid="payment-warnings"
                >
                  {paymentWarnings.map((warning) => (
                    <li key={warning.code}>⚠ {warning.message}</li>
                  ))}
                </ul>
              ) : null}
              <Field label="Observações (campos adicionais)">
                <Textarea
                  rows={3}
                  maxLength={4000}
                  value={sheet.notes}
                  onChange={(event) => update((s) => ({ ...s, notes: event.target.value }))}
                />
              </Field>
            </div>
          </section>
        ) : null}

        {step === 6 ? (
          <section className="grid gap-4" data-testid="review">
            <div>
              <h3 className="text-base font-black">Conferência</h3>
              {problems.length ? (
                <ul className="mt-2 grid gap-1 text-sm" data-testid="problems">
                  {problems.map((problem, index) => (
                    <li
                      key={index}
                      className="rounded-lg bg-destructive/10 px-3 py-1.5 text-destructive"
                    >
                      {problem.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-green-700">
                  <Check className="size-4" /> Nenhuma pendência obrigatória.
                </p>
              )}
              {paymentWarnings.length ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Há avisos de pagamento no passo 6.
                </p>
              ) : null}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                onClick={() => void generate("pdf")}
                disabled={generating !== null}
                data-testid="gen-pdf"
              >
                {generating === "pdf" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <FileText className="size-4" />
                )}{" "}
                Baixar PDF
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void generate("docx")}
                disabled={generating !== null}
                data-testid="gen-docx"
              >
                {generating === "docx" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Download className="size-4" />
                )}{" "}
                Baixar Word editável
              </Button>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={problems.length > 0 || sheet.status === "finalizada"}
              onClick={() => void finalize()}
              data-testid="finalize"
            >
              {sheet.status === "finalizada" ? "Ficha finalizada" : "Finalizar ficha"}
            </Button>
          </section>
        ) : null}
      </div>

      <footer className="flex items-center gap-2 border-t p-3">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            void persist().then((saved) => {
              if (saved) onClose();
              else toast.error("Não saiu porque a ficha não foi salva. Tente de novo.");
            });
          }}
        >
          Salvar e sair
        </Button>
        <span
          role="status"
          className={cn(
            "text-xs",
            status === "erro" ? "font-bold text-destructive" : "text-muted-foreground",
          )}
          data-testid="save-status"
        >
          {status === "salvando" ? "Salvando…" : status === "erro" ? "Erro ao salvar" : "Salvo"}
        </span>
        <div className="ml-auto flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={step === 0}
            onClick={() => setStep(step - 1)}
          >
            <ChevronLeft className="size-4" /> Voltar
          </Button>
          <Button
            type="button"
            disabled={step === STEPS.length - 1}
            onClick={() => setStep(step + 1)}
            data-testid="next"
          >
            Avançar <ChevronRight className="size-4" />
          </Button>
        </div>
      </footer>
    </div>
  );
}

function PropertyAddress({
  sheet,
  onChange,
}: {
  sheet: ContractSheet;
  onChange: (address: ContractSheet["property"]["address"]) => void;
}) {
  return <AddressFields value={sheet.property.address} onChange={onChange} />;
}
