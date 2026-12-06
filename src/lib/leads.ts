import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { CHAT_IMPORT_MARK, localDayKey } from "@/lib/whatsappChat";
import { normalizePhone, stageLabel, type Lead, type LeadSource, type LeadStage, type LeadTemperature } from "@/lib/leadsCore";

export * from "@/lib/leadsCore";

const db = supabase as any;
const LEADS_KEY = ["leads"] as const;

export type LeadActivity = { id: string; lead_id: string; created_at: string; occurred_at: string; kind: string; body: string | null; actor: string | null };
export type LeadIntegration = { source: "canal_pro" | "chaves_na_mao"; account_email: string | null; enabled: boolean; last_received_at: string | null; received_count: number; last_error: string | null; updated_at: string };

export type LeadInput = {
  name: string;
  phone?: string | null;
  email?: string | null;
  message?: string | null;
  source: LeadSource;
  property_code?: string | null;
  property_title?: string | null;
  property_url?: string | null;
  property_price?: number | null;
  transaction?: "venda" | "aluguel" | null;
  temperature?: LeadTemperature | null;
  notes?: string | null;
  owner_broker_id?: string | null;
  is_fifty?: boolean;
  fifty_broker_ids?: string[];
  next_action_at?: string | null;
  visit_at?: string | null;
  tags?: string[];
};

const clean = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);

function toRow(input: Partial<LeadInput>) {
  const row: Record<string, unknown> = {};
  if (input.name !== undefined) row.name = input.name.trim() || "Sem nome";
  if (input.phone !== undefined) row.phone = clean(normalizePhone(input.phone)) ;
  for (const key of ["email", "message", "property_code", "property_title", "property_url", "notes"] as const) if (input[key] !== undefined) row[key] = clean(input[key]);
  for (const key of ["source", "property_price", "transaction", "temperature", "owner_broker_id", "next_action_at", "visit_at", "tags", "is_fifty", "fifty_broker_ids"] as const) if (input[key] !== undefined) row[key] = input[key];
  return row;
}

export function useLeads() {
  return useQuery({
    queryKey: LEADS_KEY,
    queryFn: async (): Promise<Lead[]> => {
      const { data, error } = await db.from("leads").select("*").order("created_at", { ascending: false }).limit(1500);
      if (error) throw error;
      return (data ?? []).map((row: Lead) => ({ ...row, property_price: row.property_price === null ? null : Number(row.property_price), tags: row.tags ?? [], is_fifty: Boolean(row.is_fifty), fifty_broker_ids: row.fifty_broker_ids ?? [] }));
    },
    refetchInterval: 60_000,
  });
}

export async function logLeadActivity(leadId: string, kind: string, body: string | null, occurredAt?: string) {
  const { data: session } = await supabase.auth.getSession();
  const actor = session.session?.user.id;
  if (!actor) return;
  const { error } = await db.from("lead_activities").insert({ lead_id: leadId, kind, body, actor, ...(occurredAt ? { occurred_at: occurredAt } : {}) });
  // Registro automático do sistema nunca derruba a ação principal; o registro manual avisa se falhar.
  if (error && occurredAt) throw error;
}

/** Registra uma atividade (ligação, visita…) com data e hora; ela passa a ser a "última atividade" do lead. */
export function useAddActivity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ leadId, kind, body, occurredAt }: { leadId: string; kind: string; body: string; occurredAt: string }) => {
      await logLeadActivity(leadId, kind, body, occurredAt);
      // Ligação, WhatsApp, visita, reunião ou e-mail também contam como primeiro contato (o cartão deixa de piscar).
      if (["call", "whatsapp", "email", "visit", "meeting", "proposal_sent"].includes(kind)) {
        await db.from("leads").update({ first_contact_at: occurredAt }).eq("id", leadId).is("first_contact_at", null);
      }
    },
    onSettled: (_data, _error, vars) => {
      void queryClient.invalidateQueries({ queryKey: LEADS_KEY });
      void queryClient.invalidateQueries({ queryKey: ["lead-activities", vars.leadId] });
    },
  });
}

export function useLeadActivities(leadId: string | null) {
  return useQuery({
    queryKey: ["lead-activities", leadId],
    enabled: Boolean(leadId),
    queryFn: async (): Promise<LeadActivity[]> => {
      const { data, error } = await db.from("lead_activities").select("*").eq("lead_id", leadId).order("occurred_at", { ascending: false }).limit(120);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Mantém a lista em tempo real: qualquer mudança em leads (inclusive do webhook) atualiza a tela. */
export function useLeadsRealtime() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const channel = supabase
      .channel(`leads-board-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "leads" }, () => {
        void queryClient.invalidateQueries({ queryKey: LEADS_KEY });
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [queryClient]);
}

export function useCreateLead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: LeadInput & { raw?: Record<string, unknown> }) => {
      const { raw, ...rest } = input;
      const { data, error } = await db.from("leads").insert({ ...toRow(rest), ...(raw ? { raw } : {}) }).select("id").single();
      if (error) throw error;
      await logLeadActivity(data.id, "created", "Lead cadastrado manualmente.");
      return data.id as string;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: LEADS_KEY }),
  });
}

export function useUpdateLead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch, log }: { id: string; patch: Record<string, unknown>; log?: { kind: string; body: string } }) => {
      const { tags, ...rest } = patch;
      const row: Record<string, unknown> = { ...toRow(rest as Partial<LeadInput>), ...(tags !== undefined ? { tags } : {}) };
      for (const key of ["stage", "first_contact_at", "archived_at", "archived_reason", "whatsapp_analysis", "proposal_status"]) if (key in patch) row[key] = patch[key];
      const { error } = await db.from("leads").update(row).eq("id", id);
      if (error) throw error;
      if (log) await logLeadActivity(id, log.kind, log.body);
    },
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: LEADS_KEY });
      const previous = queryClient.getQueryData<Lead[]>(LEADS_KEY);
      if (previous && "stage" in patch) queryClient.setQueryData<Lead[]>(LEADS_KEY, previous.map((lead) => (lead.id === id ? { ...lead, stage: patch.stage as LeadStage } : lead)));
      return { previous };
    },
    onError: (_error, _vars, context) => { if (context?.previous) queryClient.setQueryData(LEADS_KEY, context.previous); },
    onSettled: (_data, _error, vars) => {
      void queryClient.invalidateQueries({ queryKey: LEADS_KEY });
      void queryClient.invalidateQueries({ queryKey: ["lead-activities", vars.id] });
    },
  });
}

/** Mover de coluna: ao sair de "Novos" o lead passa a ter atendimento (o contorno vermelho para de piscar). */
export function stagePatch(lead: Pick<Lead, "first_contact_at"> & Partial<Pick<Lead, "proposal_status">>, stage: LeadStage) {
  return { patch: { stage, ...(stage === "proposal" && !lead.proposal_status ? { proposal_status: "formalizada" } : {}), ...(stage !== "new" && !lead.first_contact_at ? { first_contact_at: new Date().toISOString() } : {}) }, log: { kind: "stage", body: `Movido para ${stageLabel(stage)}.` } };
}

/** Ações em lote (mover de etapa, atribuir, arquivar ou restaurar vários leads de uma vez). */
export function useBulkUpdateLeads() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, patch, log }: { ids: string[]; patch: Record<string, unknown>; log: { kind: string; body: string } }) => {
      if (!ids.length) return;
      for (let index = 0; index < ids.length; index += 100) {
        const chunk = ids.slice(index, index + 100);
        const { error } = await db.from("leads").update(patch).in("id", chunk);
        if (error) throw error;
        // Ao sair de "Novos", o lead passa a ter atendimento: marca o primeiro contato só onde ainda não havia.
        if (patch.stage && patch.stage !== "new") await db.from("leads").update({ first_contact_at: new Date().toISOString() }).in("id", chunk).is("first_contact_at", null);
      }
      const { data: session } = await supabase.auth.getSession();
      const actor = session.session?.user.id;
      if (actor) {
        for (let index = 0; index < ids.length; index += 100) {
          await db.from("lead_activities").insert(ids.slice(index, index + 100).map((id) => ({ lead_id: id, kind: log.kind, body: log.body, actor })));
        }
      }
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: LEADS_KEY }),
  });
}

export function useLeadIntegrations(enabled: boolean) {
  return useQuery({
    queryKey: ["lead-integrations"],
    enabled,
    queryFn: async (): Promise<LeadIntegration[]> => {
      const { data, error } = await db.from("lead_integrations").select("source, account_email, enabled, last_received_at, received_count, last_error, updated_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useSaveLeadIntegration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { source: "canal_pro" | "chaves_na_mao"; secret: string; accountEmail: string; enabled: boolean }) => {
      const { error } = await db.rpc("set_lead_integration", { _source: input.source, _secret: input.secret, _account_email: input.accountEmail, _enabled: input.enabled });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["lead-integrations"] }),
  });
}

export const leadWebhookUrl = (source: "canal_pro" | "chaves_na_mao") => `${import.meta.env.VITE_SUPABASE_URL ?? ""}/functions/v1/lead-webhook?source=${source}`;

export type LeadWebhookEvent = { id: string; created_at: string; source: "canal_pro" | "chaves_na_mao"; outcome: "received" | "duplicate" | "unauthorized" | "invalid" | "error" | "test"; http_code: number | null; detail: string | null };

/** Últimas entregas dos portais (só o gestor lê): o que chegou, o que foi recusado e por quê. */
export function useLeadWebhookEvents(enabled: boolean) {
  return useQuery({
    queryKey: ["lead-webhook-events"],
    enabled,
    refetchInterval: 10_000,
    queryFn: async (): Promise<LeadWebhookEvent[]> => {
      const { data, error } = await db.from("lead_webhook_events").select("id, created_at, source, outcome, http_code, detail").order("created_at", { ascending: false }).limit(60);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Cria um lead de teste pelo mesmo caminho dos portais (só o gestor consegue); devolve o resultado para o aviso na tela. */
export async function sendTestLead(source: "canal_pro" | "chaves_na_mao"): Promise<{ ok: boolean; error?: string }> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { ok: false, error: "Sua sessão expirou. Entre de novo." };
    const response = await fetch(`${leadWebhookUrl(source)}&test=1`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return response.ok && body.ok ? { ok: true } : { ok: false, error: body.error ?? `Falha ${response.status}` };
  } catch {
    return { ok: false, error: "Não consegui falar com o servidor. Confira a internet." };
  }
}

/**
 * Registra, de uma vez, as tentativas de contato lidas de uma conversa do WhatsApp (uma atividade por dia, com a data e a hora da
 * conversa). Pula os dias que já foram importados antes (mesma marca no texto e mesmo dia), então reenviar a conversa não duplica.
 * Também ajusta o "primeiro contato" do lead para o contato mais antigo e, pelo gatilho do banco, a "última atividade".
 */
export function useImportChatAttempts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ leadId, attempts, existing }: { leadId: string; attempts: Array<{ at: string; day: string; body: string }>; existing: Array<{ kind: string; body: string | null; occurred_at: string }> }) => {
      const { data: session } = await supabase.auth.getSession();
      const actor = session.session?.user.id;
      if (!actor || !attempts.length) return { added: 0, skipped: attempts.length };
      const known = new Set(existing.filter((item) => item.kind === "whatsapp" && item.body?.startsWith(CHAT_IMPORT_MARK)).map((item) => localDayKey(item.occurred_at)));
      const fresh = attempts.filter((item) => !known.has(item.day));
      if (fresh.length) {
        const { error } = await db.from("lead_activities").insert(fresh.map((item) => ({ lead_id: leadId, kind: "whatsapp", body: item.body, actor, occurred_at: item.at })));
        if (error) throw error;
        const earliest = fresh[0]!.at;
        await db.from("leads").update({ first_contact_at: earliest }).eq("id", leadId).is("first_contact_at", null);
        await db.from("leads").update({ first_contact_at: earliest }).eq("id", leadId).gt("first_contact_at", earliest);
      }
      return { added: fresh.length, skipped: attempts.length - fresh.length };
    },
    onSettled: (_data, _error, vars) => {
      void queryClient.invalidateQueries({ queryKey: LEADS_KEY });
      void queryClient.invalidateQueries({ queryKey: ["lead-activities", vars.leadId] });
    },
  });
}

/* ------------------------------------------------------------------ central de leads por corretor ------------------------------------------------------------------ */

export type LeadTarget = { broker_id: string; name: string; photo_url: string | null; in_roleta: boolean; roleta_status: string | null; draw_order: number | null; open_leads: number; leads_today: number };

/** Corretores para direcionar leads (Gestor e Secretária): quem está presente na roleta de hoje vem primeiro, na ordem do sorteio. */
export function useLeadTargets(enabled: boolean) {
  return useQuery({
    queryKey: ["lead-targets"],
    enabled,
    staleTime: 20_000,
    queryFn: async (): Promise<LeadTarget[]> => {
      const { data, error } = await db.rpc("lead_targets");
      if (error) throw error;
      return (data ?? []) as LeadTarget[];
    },
  });
}

/** Direciona leads para um corretor (ou tira o responsável). A regra e o registro de atividade ficam no banco. */
export function useAssignLeads() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, brokerId }: { ids: string[]; brokerId: string | null }) => {
      const { data, error } = await db.rpc("assign_leads", { _lead_ids: ids, _broker_id: brokerId });
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: LEADS_KEY });
      void queryClient.invalidateQueries({ queryKey: ["lead-targets"] });
    },
  });
}

export type PortalSource = "canal_pro" | "chaves_na_mao" | "imovelweb";
export type BrokerLeadIntegration = { id: string; broker_id: string; source: PortalSource; account_email: string | null; enabled: boolean; has_secret: boolean; last_received_at: string | null; received_count: number; last_error: string | null };

/** Integrações de portal do corretor logado (a função cria as três, desligadas, na primeira vez). */
export function useMyLeadIntegrations(enabled: boolean) {
  return useQuery({
    queryKey: ["my-lead-integrations"],
    enabled,
    queryFn: async (): Promise<BrokerLeadIntegration[]> => {
      const { data, error } = await db.rpc("my_lead_integrations");
      if (error) throw error;
      return (data ?? []) as BrokerLeadIntegration[];
    },
  });
}

export function useSaveMyLeadIntegration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { source: PortalSource; secret: string; accountEmail: string; enabled: boolean }) => {
      const { error } = await db.rpc("set_my_lead_integration", { _source: input.source, _secret: input.secret, _account_email: input.accountEmail, _enabled: input.enabled });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-lead-integrations"] }),
  });
}

/** Endereço de entrega exclusivo da integração de UM corretor (o id identifica a integração; a chave autentica). */
export const brokerLeadWebhookUrl = (source: PortalSource, integrationId: string) => `${import.meta.env.VITE_SUPABASE_URL ?? ""}/functions/v1/lead-webhook?source=${source}&i=${integrationId}`;

export type BrokerIntegrationOverview = { broker_id: string; broker_name: string; source: PortalSource; enabled: boolean; last_received_at: string | null; received_count: number; last_error: string | null };
export function useBrokerIntegrationsOverview(enabled: boolean) {
  return useQuery({
    queryKey: ["broker-integrations-overview"],
    enabled,
    queryFn: async (): Promise<BrokerIntegrationOverview[]> => {
      const { data, error } = await db.rpc("broker_lead_integrations_overview");
      if (error) throw error;
      return (data ?? []) as BrokerIntegrationOverview[];
    },
  });
}

/** Lead de teste na integração do próprio corretor (ou, com `url`, em qualquer endereço de integração). */
export async function sendTestLeadTo(url: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { ok: false, error: "Sua sessão expirou. Entre de novo." };
    const response = await fetch(`${url}&test=1`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return response.ok && body.ok ? { ok: true } : { ok: false, error: body.error ?? `Falha ${response.status}` };
  } catch {
    return { ok: false, error: "Não consegui falar com o servidor. Confira a internet." };
  }
}
