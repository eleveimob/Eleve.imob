// Uma parte (vendedor ou comprador): documentos com Smart Scan próprio + formulário completo, conferível campo a campo.
import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, FileText, Loader2, Trash2, Upload, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { addSpouseFrom, copyAddress, isMarried } from "@/lib/contractSheet/blank";
import {
  acceptProposal,
  applyValues,
  PATH_LABEL,
  toExtracted,
  type Proposal,
} from "@/lib/contractSheet/apply";
import { consolidate, detectPersonMismatch } from "@/lib/contractSheet/consolidate";
import { scanPartyDocuments, type ScannedField } from "@/lib/contractSheet/scan";
import {
  deleteSheetFile,
  saveFileExtraction,
  signedFileUrl,
  uploadSheetFile,
  type SheetFile,
} from "@/lib/contractSheet/store";
import type { MaritalStatus, Party, PropertyRegime } from "@/lib/contractSheet/types";
import {
  maskCNPJ,
  maskCPF,
  maskPhone,
  maskRG,
  validarCNPJ,
  validarCPF,
  validarEmail,
  validarTelefone,
} from "@/lib/contractSheet/validators";
import {
  AddressFields,
  DateField,
  PercentField,
  ReviewBadge,
  SelectField,
  TextField,
} from "./fields";

const MARITAL: Array<{ value: MaritalStatus; label: string }> = [
  { value: "solteiro", label: "Solteiro(a)" },
  { value: "casado", label: "Casado(a)" },
  { value: "uniao_estavel", label: "União estável" },
  { value: "divorciado", label: "Divorciado(a)" },
  { value: "separado", label: "Separado(a) judicialmente" },
  { value: "viuvo", label: "Viúvo(a)" },
];
const REGIME: Array<{ value: PropertyRegime; label: string }> = [
  { value: "comunhao_parcial", label: "Comunhão parcial de bens" },
  { value: "comunhao_universal", label: "Comunhão universal de bens" },
  { value: "separacao_total", label: "Separação total de bens" },
];

const fieldsOf = (file: SheetFile): ScannedField[] => {
  const raw = (file.extraction as { fields?: unknown }).fields;
  return Array.isArray(raw) ? (raw as ScannedField[]) : [];
};

export function PartyEditor({
  party,
  index,
  total,
  sheetId,
  files,
  reviewPaths,
  firstAddressSource,
  ensureSaved,
  onFilesChanged,
  onChange,
  onUpdate,
  onReview,
  onRemove,
  onMove,
}: {
  party: Party;
  index: number;
  total: number;
  sheetId: string;
  files: SheetFile[];
  reviewPaths: string[];
  firstAddressSource: Party | null;
  ensureSaved: () => Promise<void>;
  onFilesChanged: () => void;
  onChange: (party: Party) => void;
  /** Atualização sobre o estado ATUAL (a leitura da IA demora; o que foi digitado nesse tempo não pode ser perdido). */
  onUpdate: (change: (current: Party) => Party) => void;
  onReview: (paths: string[]) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const latestParty = useRef(party);
  latestParty.current = party;
  const latestReview = useRef(reviewPaths);
  latestReview.current = reviewPaths;
  const [busy, setBusy] = useState<string | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const title = party.role === "vendedor" ? "Vendedor" : "Comprador";
  const set = (patch: Partial<Party>) => onChange({ ...party, ...patch });
  const needs = (path: string) => (reviewPaths.includes(path) ? <ReviewBadge /> : null);
  const married = isMarried(party);
  const spouse = party.spouse;
  const setSpouse = (patch: Partial<NonNullable<Party["spouse"]>>) => {
    const base = party.spouse ?? addSpouseFrom(party).spouse;
    if (base) onChange({ ...party, spouse: { ...base, ...patch } });
  };

  async function handleFiles(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (input.current) input.current.value = "";
    if (!picked.length) return;
    try {
      setBusy("Salvando os documentos…");
      await ensureSaved();
      const saved: Array<{ saved: SheetFile; file: File }> = [];
      for (const file of picked) {
        try {
          saved.push({ saved: await uploadSheetFile(sheetId, party.id, file), file });
        } catch (error) {
          toast.error(
            error instanceof Error ? error.message : "Não foi possível enviar o arquivo.",
          );
        }
      }
      if (!saved.length) return;
      setBusy("Lendo os documentos com a IA…");
      const result = await scanPartyDocuments(
        saved.map((item) => ({ id: item.saved.id, file: item.file })),
      );
      if (!result.ok) {
        await Promise.all(
          saved.map((item) =>
            saveFileExtraction(item.saved.id, { extraction: {}, status: "erro" }).catch(
              () => undefined,
            ),
          ),
        );
        toast.error(result.error);
        onFilesChanged();
        return;
      }
      const sent = new Set(result.sentIds ?? saved.map((item) => item.saved.id));
      await Promise.all(
        saved.map((item) => {
          if (!sent.has(item.saved.id))
            return saveFileExtraction(item.saved.id, { extraction: {}, status: "erro" }).catch(
              () => undefined,
            );
          const mine = result.fields.filter((field) => field.documentId === item.saved.id);
          return saveFileExtraction(item.saved.id, {
            extraction: { fields: mine },
            detectedKind: mine[0]?.documentKind ?? null,
            confidence: mine[0]?.confidence ?? null,
            status: "processado",
          }).catch(() => undefined);
        }),
      );
      const previous = files.flatMap(fieldsOf);
      const all = toExtracted([...previous, ...result.fields]);
      const merged = consolidate(all);
      const mismatch = detectPersonMismatch(all);
      // Calcula sobre o estado de agora (não o do início da leitura) e aplica por atualização funcional.
      const applied = applyValues(latestParty.current, merged.values);
      onUpdate((current) => applyValues(current, merged.values).party);
      onReview([...new Set([...latestReview.current, ...applied.filled, ...merged.needsReview])]);
      setProposals(applied.proposals);
      setWarnings([
        ...mismatch.messages,
        ...(result.samePerson === false
          ? ["A leitura indica documentos de pessoas diferentes. Confira antes de seguir."]
          : []),
        ...result.notes,
      ]);
      toast.success(
        applied.filled.length
          ? `${applied.filled.length} campos preenchidos pela leitura. Confira os marcados.`
          : "Documentos lidos. Nenhum campo vazio para preencher.",
      );
      onFilesChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível ler os documentos.");
    } finally {
      setBusy(null);
    }
  }

  async function openFile(file: SheetFile) {
    // A aba é aberta no clique (antes do await) para o Safari/iOS não bloquear o pop-up.
    const tab = window.open("", "_blank");
    try {
      const url = await signedFileUrl(file.storagePath);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else window.location.assign(url);
    } catch {
      tab?.close();
      toast.error("Não foi possível abrir o documento.");
    }
  }

  async function removeFile(file: SheetFile) {
    if (!window.confirm(`Apagar "${file.fileName}"? Isso não pode ser desfeito.`)) return;
    try {
      await deleteSheetFile(file);
      onFilesChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível apagar.");
    }
  }

  return (
    <section
      className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5"
      data-testid={`party-${party.role}-${index}`}
    >
      <header className="flex flex-wrap items-center gap-2">
        <UserRound className="size-5 text-accent" />
        <h3 className="text-base font-black">
          {title} {total > 1 ? index + 1 : ""}
        </h3>
        <div className="ml-auto flex gap-1">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Subir ${title} ${index + 1}`}
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            <ArrowUp className="size-4" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Descer ${title} ${index + 1}`}
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          >
            <ArrowDown className="size-4" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Remover ${title} ${index + 1}`}
            disabled={total <= 1}
            onClick={onRemove}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </header>

      <div className="mt-3 rounded-xl border border-dashed border-accent/50 bg-accent/5 p-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={Boolean(busy)}
            onClick={() => input.current?.click()}
            data-testid={`scan-${party.role}-${index}`}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            Enviar documentos e ler
          </Button>
          <p className="text-xs text-muted-foreground">
            {busy ??
              "RG/CNH, CPF, certidões e comprovante de residência. Cada pessoa tem a sua leitura. A IA só preenche campos vazios."}
          </p>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"
          onChange={(event) => void handleFiles(event.target.files)}
        />
        {files.length ? (
          <ul className="mt-3 grid gap-1 text-sm">
            {files.map((file) => (
              <li key={file.id} className="flex items-center gap-2">
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left underline-offset-2 hover:underline"
                  onClick={() => void openFile(file)}
                >
                  {file.fileName}
                </button>
                <span className="text-xs text-muted-foreground">
                  {file.status === "erro" ? "não lido" : (file.detectedKind ?? "")}
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Apagar ${file.fileName}`}
                  onClick={() => void removeFile(file)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        {warnings.length ? (
          <ul
            role="alert"
            className="mt-3 grid gap-1 rounded-lg bg-destructive/10 p-2 text-xs font-medium text-destructive"
          >
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : null}
        {proposals.length ? (
          <div
            className="mt-3 rounded-lg border bg-background p-3 text-sm"
            data-testid="scan-proposals"
          >
            <p className="font-bold">A leitura trouxe valores diferentes dos que você digitou:</p>
            <ul className="mt-2 grid gap-2">
              {proposals.map((proposal) => (
                <li key={proposal.path} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">
                    {PATH_LABEL[proposal.path] ?? proposal.path}:
                  </span>
                  <span className="text-muted-foreground line-through">{proposal.current}</span>
                  <span>→ {proposal.proposed}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onChange(acceptProposal(party, proposal));
                      setProposals((list) => list.filter((item) => item !== proposal));
                    }}
                  >
                    Usar leitura
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setProposals((list) => list.filter((item) => item !== proposal))}
                  >
                    Manter o meu
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Tipo de pessoa"
          value={party.kind}
          onChange={(kind) => set({ kind: (kind || "pf") as Party["kind"] })}
          options={[
            { value: "pf", label: "Pessoa física" },
            { value: "pj", label: "Pessoa jurídica" },
          ]}
        />
        <PercentField
          label={party.role === "vendedor" ? "Participação no imóvel" : "Participação na compra"}
          value={party.sharePercent}
          onChange={(sharePercent) => set({ sharePercent })}
        />
      </div>

      {party.kind === "pj" ? (
        <div className="mt-3 grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
          <TextField
            label="Razão social"
            value={party.company?.legalName ?? ""}
            badge={needs("company.legalName")}
            onChange={(legalName) =>
              set({
                company: {
                  legalName,
                  cnpj: party.company?.cnpj ?? "",
                  headquarters: party.company?.headquarters ?? "",
                },
              })
            }
          />
          <TextField
            label="CNPJ"
            value={party.company?.cnpj ?? ""}
            badge={needs("company.cnpj")}
            mask={maskCNPJ}
            inputMode="numeric"
            error={party.company?.cnpj && !validarCNPJ(party.company.cnpj) ? "CNPJ inválido" : null}
            onChange={(cnpj) =>
              set({
                company: {
                  legalName: party.company?.legalName ?? "",
                  cnpj,
                  headquarters: party.company?.headquarters ?? "",
                },
              })
            }
          />
          <TextField
            className="sm:col-span-2"
            label="Sede"
            value={party.company?.headquarters ?? ""}
            onChange={(headquarters) =>
              set({
                company: {
                  legalName: party.company?.legalName ?? "",
                  cnpj: party.company?.cnpj ?? "",
                  headquarters,
                },
              })
            }
          />
          <TextField
            label="Representante legal"
            value={party.representative?.name ?? ""}
            badge={needs("representative.name")}
            onChange={(name) =>
              set({
                representative: {
                  name,
                  cpf: party.representative?.cpf ?? "",
                  rg: party.representative?.rg ?? "",
                  role: party.representative?.role ?? "",
                  powers: party.representative?.powers ?? "",
                },
              })
            }
          />
          <TextField
            label="CPF do representante"
            value={party.representative?.cpf ?? ""}
            mask={maskCPF}
            inputMode="numeric"
            error={
              party.representative?.cpf && !validarCPF(party.representative.cpf)
                ? "CPF inválido"
                : null
            }
            onChange={(cpf) =>
              set({
                representative: {
                  name: party.representative?.name ?? "",
                  cpf,
                  rg: party.representative?.rg ?? "",
                  role: party.representative?.role ?? "",
                  powers: party.representative?.powers ?? "",
                },
              })
            }
          />
        </div>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-6">
        <TextField
          className="sm:col-span-3"
          label={party.kind === "pj" ? "Nome do sócio / contato" : "Nome completo"}
          value={party.name}
          badge={needs("name")}
          onChange={(name) => set({ name })}
          testId={`name-${party.role}-${index}`}
        />
        <TextField
          className="sm:col-span-3"
          label="CPF"
          value={party.cpf}
          badge={needs("cpf")}
          mask={maskCPF}
          inputMode="numeric"
          error={party.cpf && !validarCPF(party.cpf) ? "CPF inválido" : null}
          onChange={(cpf) => set({ cpf })}
          testId={`cpf-${party.role}-${index}`}
        />
        <TextField
          className="sm:col-span-2"
          label="RG"
          value={party.rg}
          badge={needs("rg")}
          mask={maskRG}
          onChange={(rg) => set({ rg })}
        />
        <TextField
          className="sm:col-span-2"
          label="Órgão emissor"
          value={party.rgIssuer}
          badge={needs("rgIssuer")}
          onChange={(rgIssuer) => set({ rgIssuer })}
          maxLength={20}
        />
        <TextField
          className="sm:col-span-1"
          label="UF"
          value={party.rgIssuerState}
          onChange={(rgIssuerState) => set({ rgIssuerState: rgIssuerState.toUpperCase() })}
          maxLength={2}
        />
        <DateField
          className="sm:col-span-1"
          label="Expedição"
          badge={needs("rgIssueDate")}
          value={party.rgIssueDate}
          onChange={(rgIssueDate) => set({ rgIssueDate })}
        />
        <TextField
          className="sm:col-span-2"
          label="CNH (número)"
          value={party.cnhNumber}
          badge={needs("cnhNumber")}
          onChange={(cnhNumber) => set({ cnhNumber })}
          maxLength={20}
        />
        <TextField
          className="sm:col-span-2"
          label="Categoria"
          badge={needs("cnhCategory")}
          value={party.cnhCategory}
          onChange={(cnhCategory) => set({ cnhCategory: cnhCategory.toUpperCase() })}
          maxLength={4}
        />
        <DateField
          className="sm:col-span-2"
          label="Validade da CNH"
          badge={needs("cnhExpiry")}
          value={party.cnhExpiry}
          onChange={(cnhExpiry) => set({ cnhExpiry })}
        />
        <DateField
          className="sm:col-span-2"
          label="Nascimento"
          value={party.birthDate}
          badge={needs("birthDate")}
          onChange={(birthDate) => set({ birthDate })}
        />
        <TextField
          className="sm:col-span-2"
          label="Naturalidade"
          badge={needs("birthPlace")}
          value={party.birthPlace}
          onChange={(birthPlace) => set({ birthPlace })}
        />
        <TextField
          className="sm:col-span-2"
          label="Nacionalidade"
          badge={needs("nationality")}
          value={party.nationality}
          onChange={(nationality) => set({ nationality })}
        />
        <TextField
          className="sm:col-span-3"
          label="Nome da mãe"
          value={party.motherName}
          badge={needs("motherName")}
          onChange={(motherName) => set({ motherName })}
        />
        <TextField
          className="sm:col-span-3"
          label="Nome do pai"
          value={party.fatherName}
          onChange={(fatherName) => set({ fatherName })}
        />
        <TextField
          className="sm:col-span-2"
          label="Profissão"
          badge={needs("profession")}
          value={party.profession}
          onChange={(profession) => set({ profession })}
        />
        <TextField
          className="sm:col-span-2"
          label="Telefone"
          badge={needs("phone")}
          value={party.phone}
          mask={maskPhone}
          inputMode="tel"
          error={party.phone && !validarTelefone(party.phone) ? "Telefone incompleto" : null}
          onChange={(phone) => set({ phone })}
        />
        <TextField
          className="sm:col-span-2"
          label="E-mail"
          badge={needs("email")}
          value={party.email}
          inputMode="email"
          error={party.email && !validarEmail(party.email) ? "E-mail inválido" : null}
          onChange={(email) => set({ email })}
          maxLength={120}
        />
      </div>

      <h4 className="mt-5 text-sm font-black">Estado civil</h4>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Estado civil"
          value={party.maritalStatus}
          badge={needs("maritalStatus")}
          options={MARITAL}
          onChange={(maritalStatus) =>
            onChange({
              ...party,
              maritalStatus,
              ...(maritalStatus === "casado" || maritalStatus === "uniao_estavel"
                ? {}
                : { regime: "" as const }),
            })
          }
        />
        {married ? (
          <SelectField
            label="Regime de bens"
            value={party.regime}
            badge={needs("regime")}
            options={REGIME}
            onChange={(regime) => set({ regime })}
          />
        ) : null}
        {party.maritalStatus === "viuvo" ? (
          <DateField
            label="Data do óbito do cônjuge"
            value={party.widowDeathDate}
            onChange={(widowDeathDate) => set({ widowDeathDate })}
          />
        ) : null}
        {party.maritalStatus === "divorciado" || party.maritalStatus === "separado" ? (
          <TextField
            label="Averbação / observação"
            value={party.divorceNote}
            onChange={(divorceNote) => set({ divorceNote })}
          />
        ) : null}
      </div>
      {married ? (
        <div className="mt-3 grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
          <TextField
            label="Nome do cônjuge"
            value={spouse?.name ?? ""}
            badge={needs("spouse.name")}
            onChange={(name) => setSpouse({ name })}
          />
          <TextField
            label="CPF do cônjuge"
            badge={needs("spouse.cpf")}
            value={spouse?.cpf ?? ""}
            mask={maskCPF}
            inputMode="numeric"
            error={spouse?.cpf && !validarCPF(spouse.cpf) ? "CPF inválido" : null}
            onChange={(cpf) => setSpouse({ cpf })}
          />
          <TextField
            label="RG do cônjuge"
            badge={needs("spouse.rg")}
            value={spouse?.rg ?? ""}
            mask={maskRG}
            onChange={(rg) => setSpouse({ rg })}
          />
          <TextField
            label="Profissão do cônjuge"
            badge={needs("spouse.profession")}
            value={spouse?.profession ?? ""}
            onChange={(profession) => setSpouse({ profession })}
          />
          <DateField
            label="Data do casamento"
            badge={needs("spouse.marriageDate")}
            value={spouse?.marriageDate ?? ""}
            onChange={(marriageDate) => setSpouse({ marriageDate })}
          />
          <TextField
            label="Cartório do casamento"
            badge={needs("spouse.marriageRegistry")}
            value={spouse?.marriageRegistry ?? ""}
            onChange={(marriageRegistry) => setSpouse({ marriageRegistry })}
          />
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={spouse?.participates ?? true}
              onChange={(event) => setSpouse({ participates: event.target.checked })}
            />
            O cônjuge participa e assina o contrato
          </label>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-black">Endereço</h4>
        {firstAddressSource ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onChange(copyAddress(firstAddressSource, party))}
          >
            Mesmo endereço de {firstAddressSource.name.split(" ")[0] || "outra parte"}
          </Button>
        ) : null}
      </div>
      <div className="mt-2">
        <AddressFields
          value={party.address}
          onChange={(address) => set({ address })}
          badge={needs("address.street")}
        />
      </div>
    </section>
  );
}
