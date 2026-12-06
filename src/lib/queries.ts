import { selectWithTeam } from "@/lib/teamData";
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Broker, Sale, SaleStatus } from "./ranking";
import { scanFileMime, uploadErrorMessage } from "./contractScan/extract";

const db = supabase as any;

async function triggerWebPush(event: Record<string, string>) {
  try {
    await supabase.functions.invoke("send-web-push", { body: event });
  } catch (error) {
    console.warn("Web Push não pôde ser disparado.", error);
  }
}

// Ex-corretores (archived_at preenchido) ficam fora da equipe, da roleta e das seleções;
// só aparecem pelo nome nos registros antigos, via useAllBrokers.
async function fetchBrokers(): Promise<Broker[]> {
  const { data, error } = await db
    .from("brokers")
    .select("*")
    .is("archived_at", null)
    .order("name");
  if (error) throw error;
  return (data ?? []) as Broker[];
}

export function useBrokers() {
  return useQuery({ queryKey: ["brokers"], queryFn: fetchBrokers });
}

/**
 * Equipe ativa inteira (corretores e gerentes; só id e nome) para escolher captadores e participantes em cadastros.
 * A tabela de corretores só mostra à conta o que ela pode ver (a própria linha ou a equipe); o diretório é seguro e mostra todos.
 */
export function useBrokerDirectory(enabled = true) {
  return useQuery({
    queryKey: ["verified-broker-directory"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Array<{ id: string; name: string }>> => {
      const { data, error } = await (supabase as any).rpc("verified_broker_directory");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string }>;
    },
  });
}

async function fetchAllBrokers(): Promise<Broker[]> {
  const { data, error } = await supabase.from("brokers").select("*").order("name");
  if (error) throw error;
  return (data ?? []) as unknown as Broker[];
}

/** Todos os corretores, inclusive ex-corretores: para mostrar nomes em vendas, captações, locações e pagamentos antigos. */
export function useAllBrokers() {
  return useQuery({ queryKey: ["brokers", "all"], queryFn: fetchAllBrokers });
}

async function fetchSales(team = false): Promise<Sale[]> {
  // Só a gerência (resultados da equipe) pede a visão da equipe (team_sales, sem comissão); em todo o resto o gerente vê apenas as próprias vendas, com o RLS de sempre.
  const build = (table: string) => (supabase as any).from(table).select("*").order("sale_date", { ascending: false });
  const data = team ? await selectWithTeam("sales", "team_sales", build, "sale_date") : (await build("sales").then((res: { data: unknown[] | null; error: unknown }) => { if (res.error) throw res.error; return res.data ?? []; })) as Array<Record<string, unknown>>;
  return data.map((s: any) => ({
    ...s,
    sale_value: Number(s.sale_value),
    is_fifty: Boolean((s as any).is_fifty),
    fifty_broker_id: (s as any).fifty_broker_id ?? null,
    seller_partner_ids: (s as any).seller_partner_ids ?? [],
    captor_broker_ids: (s as any).captor_broker_ids ?? [],
    manager_broker_ids: (s as any).manager_broker_ids ?? [],
    commission_amount:
      (s as any).commission_amount == null ? null : Number((s as any).commission_amount),
    commission_pct: (s as any).commission_pct == null ? null : Number((s as any).commission_pct),
  })) as unknown as Sale[];
}

/** `team: true` (só na gerência) soma a visão da equipe do gerente; sem isso vêm só as vendas que a conta já podia ler. */
export function useSales(options: { team?: boolean } = {}) {
  const team = options.team === true;
  const queryClient = useQueryClient();

  useEffect(() => {
    // Vários componentes consomem useSales simultaneamente. Cada inscrição precisa
    // de um canal próprio; reutilizar o mesmo nome após subscribe() faz o Realtime
    // rejeitar o segundo callback e derrubar a tela.
    const channel = supabase
      .channel(`sales-live-results-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "sales" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["sales"] });
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return useQuery({ queryKey: team ? ["sales", "team"] : ["sales"], queryFn: () => fetchSales(team), staleTime: 30_000 });
}

/** Começa a buscar os dados mais usados assim que há sessão, em paralelo com a checagem de acesso. */
export function prefetchCoreData(qc: QueryClient) {
  void qc.prefetchQuery({ queryKey: ["brokers"], queryFn: fetchBrokers });
  void qc.prefetchQuery({ queryKey: ["sales"], queryFn: () => fetchSales() });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["brokers"] });
    void qc.invalidateQueries({ queryKey: ["sales"] });
    // Telas que dependem das vendas também se atualizam na hora (sem precisar recarregar a página).
    for (const key of [
      "financial-payments",
      "my-financial-results",
      "receivables-forecast",
      "my-ranking-position",
      "purchase-proposals",
      "captures",
      "captures-owners",
      "access-accounts",
    ]) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };
}

export type BrokerInput = {
  name: string;
  email?: string | null;
  phone?: string | null;
  photo_url?: string | null;
};

export function useSaveBroker() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: BrokerInput }) => {
      if (id) {
        const { data, error } = await supabase
          .from("brokers")
          .update(values)
          .eq("id", id)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data)
          throw new Error(
            "O cadastro não foi alterado. Confira sua permissão e recarregue a equipe.",
          );
      } else {
        const { data, error } = await supabase
          .from("brokers")
          .insert(values)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error("O corretor não foi salvo. Confira o acesso de gestor.");
      }
    },
    onSuccess: invalidate,
  });
}

function signatureDataUrlToBlob(signatureDataUrl: string) {
  return fetch(signatureDataUrl).then(async (response) => {
    if (!response.ok) throw new Error("Não foi possível preparar a imagem da assinatura.");
    return response.blob();
  });
}

export function useSaveBrokerAuthorizationSignature() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      brokerId,
      signatureDataUrl,
    }: {
      brokerId: string;
      signatureDataUrl: string;
    }) => {
      const path = `${brokerId}/authorization-signature.png`;
      const signatureFile = await signatureDataUrlToBlob(signatureDataUrl);
      const { error: uploadError } = await db.storage
        .from("broker-authorization-signatures")
        .upload(path, signatureFile, { contentType: "image/png", upsert: true });
      if (uploadError) throw uploadError;

      const { error: updateError } = await db.rpc("save_broker_authorization_signature_path", {
        _broker_id: brokerId,
        _path: path,
      });
      if (updateError) throw updateError;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["brokers"] }),
  });
}

/** The broker's signature overlay is an enhancement to the generated PDF,
 * not a requirement — any failure here (missing column/bucket if the
 * signature SQL hasn't been installed yet, no signature saved, a broken
 * path, RLS) must not block downloading the actual authorization PDF, so
 * every failure mode resolves to "no signature available" instead of
 * throwing. */
export async function getBrokerAuthorizationSignatureUrl(brokerId: string | null | undefined) {
  if (!brokerId) return null;
  try {
    const { data: broker, error: brokerError } = await db
      .from("brokers")
      .select("authorization_signature_path")
      .eq("id", brokerId)
      .maybeSingle();
    if (brokerError) return null;
    const path = broker?.authorization_signature_path as string | null | undefined;
    if (!path) return null;

    const { data, error } = await db.storage
      .from("broker-authorization-signatures")
      .createSignedUrl(path, 300);
    if (error) return null;
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}

export function useDeleteBroker() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      // A função do banco cuida dos vínculos (Fifty, propostas, pagamentos) e explica quando não dá para excluir.
      const { error } = await (supabase as any).rpc("admin_delete_broker", { _broker_id: id });
      if (!error) return;
      const message = String(error.message ?? "");
      if (/admin_delete_broker|schema cache|does not exist/i.test(message)) {
        throw new Error(
          "A exclusão completa de corretores ainda não foi instalada no banco. Rode o SQL INSTALL_2026_10_19_PARTE3 no Lovable Cloud.",
        );
      }
      throw new Error(message || "Não foi possível excluir o corretor.");
    },
    onSuccess: invalidate,
  });
}

export type SaleInput = {
  broker_id: string;
  capture_id?: string | null;
  coordinator_broker_id?: string | null;
  coordinator_name_snapshot?: string | null;
  coordinator_overridden?: boolean;
  coordinator_override_reason?: string | null;
  fifty_broker_id?: string | null;
  is_fifty?: boolean;
  seller_partner_ids?: string[];
  captor_broker_ids?: string[];
  manager_broker_ids?: string[];
  property_code: string;
  sale_value: number;
  sale_date: string;
  /** Data real da proposta. Não deve ser inferida a partir do contrato. */
  proposal_date?: string | null;
  status: SaleStatus;
  notes?: string | null;
  seller_name?: string | null;
  buyer_name?: string | null;
  property_address?: string | null;
  commission_amount?: number | null;
  commission_pct?: number | null;
  /** Data prevista para a imobiliária receber a comissão (alimenta a previsão de recebimentos). */
  commission_due_date?: string | null;
};

const CONTRACT_BUCKET = "sale-contracts";

function safeFileName(name: string) {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return (cleaned || "contrato").slice(-90);
}

/** Link temporário (5 min) para abrir o contrato anexado a uma venda. */
export async function getSaleContractUrl(path: string) {
  const { data, error } = await (supabase as any).storage
    .from(CONTRACT_BUCKET)
    .createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error("Não foi possível abrir o contrato anexado.");
  return String(data.signedUrl);
}

export function useSaveSale() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({
      id,
      values,
      contractFile,
      previousContractPath,
    }: {
      id?: string;
      values: SaleInput;
      contractFile?: File | null;
      previousContractPath?: string | null;
    }) => {
      // O id é definido antes para o arquivo e a venda ficarem no mesmo caminho.
      const saleId = id ?? crypto.randomUUID();
      const payload: Record<string, unknown> = { ...values };
      let uploadedPath: string | null = null;

      if (contractFile) {
        // getUser() valida a identidade no servidor Supabase e atualiza os tokens
        // quando possível. getSession() isolado pode retornar estado de sessão
        // ausente/desatualizado em previews e não valida a identidade na rede.
        let { data: authData, error: authError } = await supabase.auth.getUser();
        if (!authData.user) {
          // Se um token de atualização ainda estiver disponível, tente renová-lo
          // UMA vez. Nunca prossiga com identificadores fornecidos pelo navegador.
          const { data: stored } = await supabase.auth.getSession();
          if (stored.session?.refresh_token) {
            const { error: refreshError } = await supabase.auth.refreshSession();
            if (!refreshError) {
              const retry = await supabase.auth.getUser();
              authData = retry.data;
              authError = retry.error;
            }
          }
        }
        const userId = authData.user?.id;
        if (!userId) {
          throw new Error(
            authError?.message?.includes("fetch")
              ? "Não foi possível verificar a sessão com o servidor. Confira a conexão e tente novamente; o formulário permanece preenchido."
              : "Sua sessão não está ativa. Entre novamente na ELEVE antes de anexar o contrato; os campos preenchidos foram mantidos.",
          );
        }
        const path = `${userId}/${saleId}/${Date.now()}-${safeFileName(contractFile.name)}`;
        const { error: uploadError } = await (supabase as any).storage
          .from(CONTRACT_BUCKET)
          .upload(path, contractFile, { contentType: scanFileMime(contractFile), upsert: false });
        if (uploadError)
          throw new Error(
            uploadErrorMessage("Não foi possível anexar o contrato", uploadError.message),
          );
        uploadedPath = path;
        payload.contract_path = path;
        payload.contract_name = contractFile.name.slice(0, 200);
      }

      const write = async (body: Record<string, unknown>) => {
        const { data, error } = id
          ? await (supabase as any)
              .from("sales")
              .update(body)
              .eq("id", id)
              .select("id")
              .maybeSingle()
          : await (supabase as any)
              .from("sales")
              .insert({ id: saleId, ...body })
              .select("id")
              .maybeSingle();
        if (!error && !data)
          return new Error(
            "A venda não foi gravada. Verifique suas permissões ou se o registro ainda existe.",
          );
        return error;
      };
      try {
        let error = await write(payload);
        // Banco ainda sem a coluna da previsão (SQL não executado): salva sem ela em vez de falhar.
        if (error && /commission_due_date/i.test(String(error.message ?? ""))) {
          const { commission_due_date: _ignored, ...rest } = payload;
          error = await write(rest);
        }
        if (error) throw error;
      } catch (error) {
        // A venda não foi salva: não deixa um arquivo órfão no armazenamento.
        if (uploadedPath)
          await (supabase as any).storage
            .from(CONTRACT_BUCKET)
            .remove([uploadedPath])
            .catch(() => undefined);
        throw error;
      }

      // Contrato substituído: remove o arquivo antigo (se falhar, não atrapalha a venda).
      if (uploadedPath && previousContractPath && previousContractPath !== uploadedPath) {
        await (supabase as any).storage
          .from(CONTRACT_BUCKET)
          .remove([previousContractPath])
          .catch(() => undefined);
      }
      if (id && values.status === "signed")
        await triggerWebPush({ event: "sale_signed", sale_id: id });
      if (!id) {
        // Avisa o próprio navegador para não exibir o pop-up da venda que acabou de ser registrada aqui.
        if (typeof window !== "undefined")
          window.dispatchEvent(new CustomEvent("eleve:local-sale", { detail: saleId }));
        await triggerWebPush({ event: "sale_created", sale_id: saleId });
        if (values.status === "signed")
          await triggerWebPush({ event: "sale_signed", sale_id: saleId });
      }
      return saleId;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateSaleStatus() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: SaleStatus }) => {
      const { data, error } = await supabase
        .from("sales")
        .update({ status })
        .eq("id", id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data)
        throw new Error("Não foi possível atualizar o status. Sua conta pode não ter permissão.");
      // Assinatura confirmada: o corretor recebe o "parabéns" também por notificação (celular/computador).
      if (status === "signed") await triggerWebPush({ event: "sale_signed", sale_id: id });
    },
    onSuccess: invalidate,
  });
}

export function useDeleteSale() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data: existing } = await (supabase as any)
        .from("sales")
        .select("contract_path")
        .eq("id", id)
        .maybeSingle();
      const { error } = await supabase.from("sales").delete().eq("id", id);
      if (error) throw error;
      const path = existing?.contract_path as string | null | undefined;
      if (path)
        await (supabase as any).storage
          .from(CONTRACT_BUCKET)
          .remove([path])
          .catch(() => undefined);
    },
    onSuccess: invalidate,
  });
}
