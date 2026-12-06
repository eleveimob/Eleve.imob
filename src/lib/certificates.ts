import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import JSZip from "jszip";
import { supabase } from "@/integrations/supabase/client";
import { isGeosiapCert } from "../../supabase/functions/_shared/geosiap/certificateRules";
import {
  CERTIFICATE_BY_KEY,
  certificatesFor,
  zipFileName,
  zipPathFor,
  type CertificateStatus,
  type PartyKind,
} from "./certificateCatalog";

export * from "./certificateCatalog";

const db = supabase as any;
const BUCKET = "certificate-files";

export type PartyRole = "seller" | "buyer";

export type CertificateDossier = {
  id: string;
  title: string;
  broker_id: string | null;
  property_code: string | null;
  registry_number: string | null;
  registry_office: string | null;
  municipal_registration: string | null;
  property_address: string | null;
  sale_id: string | null;
  proposal_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type CertificateParty = {
  id: string;
  dossier_id: string;
  role: PartyRole;
  kind: PartyKind;
  name: string;
  document: string | null;
  birth_date: string | null;
  mother_name: string | null;
  father_name: string | null;
  rg?: string | null;
  gender?: "M" | "F" | null;
  email: string | null;
  position: number;
};

export type CertificateItem = {
  id: string;
  dossier_id: string;
  party_id: string | null;
  cert_key: string;
  status: CertificateStatus;
  requested_at: string | null;
  issued_at: string | null;
  valid_until: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  notes: string | null;
  /** 'api' quando a certidão foi emitida pela integração; 'manual' quando o PDF foi enviado pelo corretor. */
  source?: "manual" | "api";
  auto_outcome?: "negativa" | "com_apontamentos" | "consulta" | "pedido" | null;
  /** Número do pedido no tribunal (TJSP, em duas etapas). */
  auto_ref?: string | null;
  auto_summary?: string | null;
  auto_error?: string | null;
};

export type DossierInput = Pick<CertificateDossier, "title" | "broker_id" | "property_code" | "registry_number" | "registry_office" | "municipal_registration" | "property_address" | "sale_id" | "proposal_id" | "notes">;
export type PartyInput = Pick<CertificateParty, "role" | "kind" | "name" | "document" | "birth_date" | "mother_name" | "father_name" | "email"> & { rg?: string | null; gender?: "M" | "F" | null };

const KEY = ["certificate-dossiers"];

/** Linhas de certidão (pendentes) para o imóvel ou para uma pessoa. */
function itemRowsFor(dossierId: string, party: { id: string; kind: PartyKind } | null) {
  return certificatesFor(party ? party.kind : "property").map((definition) => ({
    id: crypto.randomUUID(),
    dossier_id: dossierId,
    party_id: party?.id ?? null,
    cert_key: definition.key,
  }));
}

export type DossierSummary = { dossier: CertificateDossier; items: Array<Pick<CertificateItem, "status" | "valid_until">> };

export function useDossiers() {
  return useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<DossierSummary[]> => {
      const [{ data: dossiers, error }, { data: items, error: itemsError }] = await Promise.all([
        db.from("certificate_dossiers").select("*").order("created_at", { ascending: false }),
        db.from("certificate_items").select("dossier_id, status, valid_until"),
      ]);
      if (error || itemsError) throw error ?? itemsError;
      const byDossier = new Map<string, Array<Pick<CertificateItem, "status" | "valid_until">>>();
      for (const item of items ?? []) byDossier.set(item.dossier_id, [...(byDossier.get(item.dossier_id) ?? []), item]);
      return (dossiers ?? []).map((dossier: CertificateDossier) => ({ dossier, items: byDossier.get(dossier.id) ?? [] }));
    },
  });
}

export function useDossier(id: string) {
  return useQuery({
    queryKey: [...KEY, id],
    queryFn: async () => {
      const [dossier, parties, items] = await Promise.all([
        db.from("certificate_dossiers").select("*").eq("id", id).maybeSingle(),
        db.from("certificate_parties").select("*").eq("dossier_id", id).order("position").order("created_at"),
        db.from("certificate_items").select("*").eq("dossier_id", id),
      ]);
      const error = dossier.error ?? parties.error ?? items.error;
      if (error) throw error;
      return {
        dossier: dossier.data as CertificateDossier | null,
        parties: (parties.data ?? []) as CertificateParty[],
        items: (items.data ?? []) as CertificateItem[],
      };
    },
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: KEY });
}

export function useCreateDossier() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ dossier, parties }: { dossier: DossierInput; parties: PartyInput[] }) => {
      // O id é gerado aqui: a política de leitura só enxerga o dossiê depois de gravado.
      const id = crypto.randomUUID();
      const { error } = await db.from("certificate_dossiers").insert({ id, ...dossier });
      if (error) throw error;
      const partyRows = parties.map((party, position) => ({ id: crypto.randomUUID(), dossier_id: id, position, ...party }));
      if (partyRows.length) {
        const { error: partiesError } = await db.from("certificate_parties").insert(partyRows);
        if (partiesError) throw partiesError;
      }
      const items = [itemRowsFor(id, null), ...partyRows.map((party) => itemRowsFor(id, party))].flat();
      const { error: itemsError } = await db.from("certificate_items").insert(items);
      if (itemsError) throw itemsError;
      return id;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateDossier() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, ...patch }: Partial<DossierInput> & { id: string }) => {
      const { error } = await db.from("certificate_dossiers").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

async function removeFiles(paths: Array<string | null>) {
  const list = paths.filter(Boolean) as string[];
  if (!list.length) return;
  const { error } = await db.storage.from(BUCKET).remove(list);
  if (error) throw error;
}

export function useDeleteDossier() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data: items } = await db.from("certificate_items").select("file_path").eq("dossier_id", id);
      await removeFiles((items ?? []).map((item: { file_path: string | null }) => item.file_path));
      const { error } = await db.from("certificate_dossiers").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useSaveParty() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, dossierId, position, ...party }: PartyInput & { id?: string; dossierId: string; position: number }) => {
      if (id) {
        const { data: previous } = await db.from("certificate_parties").select("kind").eq("id", id).maybeSingle();
        const { error } = await db.from("certificate_parties").update(party).eq("id", id);
        if (error) throw error;
        // Mudou de PF para PJ (ou o contrário): acerta as certidões que valem para o novo tipo.
        if (previous && previous.kind !== party.kind) {
          const valid = new Set(certificatesFor(party.kind).map((c) => c.key));
          const { data: current } = await db.from("certificate_items").select("id, cert_key, file_path").eq("party_id", id);
          const stale = (current ?? []).filter((item: { cert_key: string }) => !valid.has(item.cert_key));
          await removeFiles(stale.map((item: { file_path: string | null }) => item.file_path));
          if (stale.length) await db.from("certificate_items").delete().in("id", stale.map((item: { id: string }) => item.id));
          const existing = new Set((current ?? []).map((item: { cert_key: string }) => item.cert_key));
          const missing = itemRowsFor(dossierId, { id, kind: party.kind }).filter((row) => !existing.has(row.cert_key));
          if (missing.length) await db.from("certificate_items").insert(missing);
        }
        return;
      }
      const partyId = crypto.randomUUID();
      const { error } = await db.from("certificate_parties").insert({ id: partyId, dossier_id: dossierId, position, ...party });
      if (error) throw error;
      const { error: itemsError } = await db.from("certificate_items").insert(itemRowsFor(dossierId, { id: partyId, kind: party.kind }));
      if (itemsError) throw itemsError;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteParty() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (partyId: string) => {
      const { data: items } = await db.from("certificate_items").select("file_path").eq("party_id", partyId);
      await removeFiles((items ?? []).map((item: { file_path: string | null }) => item.file_path));
      const { error } = await db.from("certificate_parties").delete().eq("id", partyId);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateItem() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, ...patch }: Partial<Pick<CertificateItem, "status" | "requested_at" | "issued_at" | "valid_until" | "notes">> & { id: string }) => {
      const { error } = await db.from("certificate_items").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

const safeFileName = (name: string) => name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);

export function useUploadItemFile() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ item, file, validUntil }: { item: CertificateItem; file: File; validUntil: string | null }) => {
      const path = `${item.dossier_id}/${item.id}/${Date.now()}-${safeFileName(file.name)}`;
      const { error: uploadError } = await db.storage.from(BUCKET).upload(path, file, { contentType: file.type || "application/pdf", upsert: false });
      if (uploadError) throw uploadError;
      const { error } = await db.from("certificate_items").update({
        status: "received", file_path: path, file_name: file.name, file_size: file.size, valid_until: validUntil,
        issued_at: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()),
      }).eq("id", item.id);
      if (error) {
        await removeFiles([path]);
        throw error;
      }
      if (item.file_path) await removeFiles([item.file_path]).catch(() => undefined);
    },
    onSuccess: invalidate,
  });
}

export function useRemoveItemFile() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (item: CertificateItem) => {
      await removeFiles([item.file_path]);
      const { error } = await db.from("certificate_items").update({ status: "pending", file_path: null, file_name: null, file_size: null, issued_at: null, valid_until: null }).eq("id", item.id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

/** Link temporário (10 min) para abrir o PDF. */
export async function certificateFileUrl(path: string) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 600);
  if (error || !data?.signedUrl) throw new Error("Não foi possível abrir o arquivo.");
  return data.signedUrl as string;
}

/** Monta o ZIP do dossiê com as certidões recebidas, nas pastas e nomes do padrão. */
export async function buildDossierZip(dossier: CertificateDossier, parties: CertificateParty[], items: CertificateItem[]) {
  const zip = new JSZip();
  const partyById = new Map(parties.map((party) => [party.id, party]));
  let count = 0;
  for (const item of items) {
    if (item.status !== "received" || !item.file_path) continue;
    const definition = CERTIFICATE_BY_KEY.get(item.cert_key);
    if (!definition) continue;
    const { data, error } = await db.storage.from(BUCKET).download(item.file_path);
    if (error || !data) throw new Error(`Não foi possível baixar ${definition.label}.`);
    const party = item.party_id ? partyById.get(item.party_id) ?? null : null;
    let path = zipPathFor(definition, party);
    if (!/\.pdf$/i.test(item.file_name ?? ".pdf")) path = path.replace(/\.pdf$/, item.file_name!.slice(item.file_name!.lastIndexOf(".")));
    zip.file(path, data);
    count += 1;
  }
  if (!count) throw new Error("Nenhuma certidão recebida para incluir no dossiê.");
  const blob = await zip.generateAsync({ type: "blob" });
  return { blob, fileName: zipFileName(dossier.registry_number, dossier.title), count };
}

export type AutoFetchResult = { ok: true; outcome: "negativa" | "com_apontamentos" | "consulta" | "pedido"; summary: string; valid_until: string | null; issued_at: string | null };

/** Emite uma certidão pela API (Edge Function certificate-fetch). O token da API fica só no servidor. */
export async function fetchCertificateByApi(itemId: string, certKey?: string): Promise<AutoFetchResult> {
  // As certidões do imóvel no GeoSIAP têm função própria (portal público, sem token de API).
  const functionName = certKey && isGeosiapCert(certKey) ? "geosiap-certificate" : "certificate-fetch";
  const { data, error } = await supabase.functions.invoke(functionName, { body: { item_id: itemId } });
  if (error) {
    let message = "Não foi possível emitir agora. Tente novamente ou emita pelo portal oficial.";
    try {
      const body = await (error as { context?: Response }).context?.json?.();
      if (body?.error) message = String(body.error);
    } catch { /* resposta sem corpo legível: fica a mensagem padrão */ }
    throw new Error(message);
  }
  return data as AutoFetchResult;
}

/** Estado da integração (configurada ou não), para a tela esconder o botão quando ainda não há chave. */
export function useCertificateAutomationStatus() {
  return useQuery({
    queryKey: ["certificate-automation-status"],
    // Reconfere ao abrir e ao voltar para a aba: depois de criar um secret no Supabase o botão aparece sem esperar.
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: "always",
    queryFn: async (): Promise<{ configured: boolean; govbr: boolean }> => {
      const { data, error } = await supabase.functions.invoke("certificate-fetch", { body: { action: "status" } });
      if (error) return { configured: false, govbr: false };
      const status = data as { configured?: boolean; govbr?: boolean } | null;
      return { configured: Boolean(status?.configured), govbr: Boolean(status?.govbr) };
    },
  });
}

export function useFetchCertificate() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (item: { id: string; cert_key: string }) => fetchCertificateByApi(item.id, item.cert_key),
    onSettled: () => invalidate(),
  });
}
