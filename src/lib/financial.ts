import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type FinancialPaymentStatus = "authorization_generated" | "paid";

export type FinancialPayment = {
  id: string;
  sale_id: string;
  brokerage_commission_pct: number;
  brokerage_commission_amount: number;
  seller_broker_id: string;
  seller_broker_2_id: string | null;
  captor_broker_id: string;
  captor_broker_2_id: string | null;
  coordinator_broker_id: string | null;
  manager_broker_id: string;
  seller_share_pct: number;
  captor_share_pct: number;
  coordinator_share_pct: number;
  manager_share_pct: number;
  seller_prize_amount: number;
  seller_amount: number;
  seller_amount_2: number;
  captor_amount: number;
  captor_amount_2: number;
  coordinator_amount: number;
  /** Espelho dos nomes de coluna persistidos no banco (compatibilidade com relatórios). */
  coordination_amount?: number;
  coordination_share_pct?: number;
  manager_amount: number;
  company_net_amount: number;
  payment_status: FinancialPaymentStatus;
  authorization_generated_at: string;
  authorization_generated_by: string | null;
  paid_at: string | null;
  paid_by: string | null;
  /** Assinatura do Gestor na autorização (gerada pela Secretária); o pagamento só acontece depois dela. */
  signed_at?: string | null;
  signed_by?: string | null;
  /** Data em que a comissão foi recebida pela imobiliária (pagamentos já efetuados contam como recebida). */
  commission_received_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type FinancialOwnResult = {
  payment_id: string;
  sale_id: string;
  property_code: string;
  sale_date: string;
  payment_status: FinancialPaymentStatus;
  paid_at: string | null;
  roles: string[];
  own_amount: number;
};

export type FinancialResetAudit = {
  id: string;
  original_payment_id: string;
  sale_id: string;
  property_code: string;
  sale_date: string;
  sale_value: number;
  previous_payment_status: FinancialPaymentStatus;
  brokerage_commission_pct: number;
  brokerage_commission_amount: number;
  seller_broker_id: string;
  seller_broker_2_id: string | null;
  captor_broker_id: string;
  captor_broker_2_id: string | null;
  coordinator_broker_id: string | null;
  manager_broker_id: string;
  seller_share_pct: number;
  captor_share_pct: number;
  coordinator_share_pct: number;
  manager_share_pct: number;
  seller_prize_amount: number;
  seller_amount: number;
  seller_amount_2: number;
  captor_amount: number;
  captor_amount_2: number;
  coordinator_amount: number;
  /** Espelho dos nomes de coluna persistidos no banco (compatibilidade com relatórios). */
  coordination_amount?: number;
  coordination_share_pct?: number;
  manager_amount: number;
  company_net_amount: number;
  previous_authorization_generated_at: string | null;
  previous_paid_at: string | null;
  reset_at: string;
  reset_by: string | null;
};

function normalizePayment(row: any): FinancialPayment {
  return {
    ...row,
    seller_broker_2_id: row.seller_broker_2_id ?? null,
    captor_broker_2_id: row.captor_broker_2_id ?? null,
    coordinator_broker_id: row.coordinator_broker_id ?? null,
    brokerage_commission_pct: Number(row.brokerage_commission_pct),
    brokerage_commission_amount: Number(row.brokerage_commission_amount),
    seller_share_pct: Number(row.seller_share_pct),
    captor_share_pct: Number(row.captor_share_pct),
    coordinator_share_pct: Number(row.coordination_share_pct ?? row.coordinator_share_pct ?? 0),
    manager_share_pct: Number(row.manager_share_pct),
    seller_prize_amount: Number(row.seller_prize_amount ?? 0),
    seller_amount: Number(row.seller_amount),
    seller_amount_2: Number(row.seller_amount_2 ?? 0),
    captor_amount: Number(row.captor_amount),
    captor_amount_2: Number(row.captor_amount_2 ?? 0),
    coordinator_amount: Number(row.coordination_amount ?? row.coordinator_amount ?? 0),
    coordination_amount: Number(row.coordination_amount ?? row.coordinator_amount ?? 0),
    coordination_share_pct: Number(row.coordination_share_pct ?? row.coordinator_share_pct ?? 0),
    manager_amount: Number(row.manager_amount),
    company_net_amount: Number(row.company_net_amount),
    payment_status: (row.payment_status ??
      (row.paid_at ? "paid" : "authorization_generated")) as FinancialPaymentStatus,
    authorization_generated_at: row.authorization_generated_at ?? row.created_at,
    authorization_generated_by: row.authorization_generated_by ?? null,
    paid_at: row.paid_at ?? null,
    paid_by: row.paid_by ?? null,
    signed_at: row.signed_at ?? null,
    signed_by: row.signed_by ?? null,
    commission_received_at: row.commission_received_at ?? null,
  } as FinancialPayment;
}

function normalizeReset(row: any): FinancialResetAudit {
  return {
    ...row,
    seller_broker_2_id: row.seller_broker_2_id ?? null,
    captor_broker_2_id: row.captor_broker_2_id ?? null,
    coordinator_broker_id: row.coordinator_broker_id ?? null,
    sale_value: Number(row.sale_value),
    brokerage_commission_pct: Number(row.brokerage_commission_pct),
    brokerage_commission_amount: Number(row.brokerage_commission_amount),
    seller_share_pct: Number(row.seller_share_pct),
    captor_share_pct: Number(row.captor_share_pct),
    coordinator_share_pct: Number(row.coordination_share_pct ?? row.coordinator_share_pct ?? 0),
    manager_share_pct: Number(row.manager_share_pct),
    seller_prize_amount: Number(row.seller_prize_amount ?? 0),
    seller_amount: Number(row.seller_amount),
    seller_amount_2: Number(row.seller_amount_2 ?? 0),
    captor_amount: Number(row.captor_amount),
    captor_amount_2: Number(row.captor_amount_2 ?? 0),
    coordinator_amount: Number(row.coordination_amount ?? row.coordinator_amount ?? 0),
    coordination_amount: Number(row.coordination_amount ?? row.coordinator_amount ?? 0),
    coordination_share_pct: Number(row.coordination_share_pct ?? row.coordinator_share_pct ?? 0),
    manager_amount: Number(row.manager_amount),
    company_net_amount: Number(row.company_net_amount),
  } as FinancialResetAudit;
}

async function fetchPaymentById(id: string): Promise<FinancialPayment> {
  const { data, error } = await db.from("financial_payments").select("*").eq("id", id).single();
  if (error) throw error;
  return normalizePayment(data);
}

async function triggerWebPush(event: {
  event: "payment_authorization" | "payment_paid";
  payment_id: string;
}) {
  try {
    await supabase.functions.invoke("send-web-push", { body: event });
  } catch (error) {
    console.warn("Web Push financeiro não pôde ser disparado.", error);
  }
}

export function useFinancialPayments(enabled = true) {
  return useQuery({
    queryKey: ["financial-payments"],
    enabled,
    queryFn: async (): Promise<FinancialPayment[]> => {
      const { data, error } = await db
        .from("financial_payments")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map(normalizePayment);
    },
  });
}

export function useMyFinancialResults(year: number, month?: number, enabled = true) {
  return useQuery({
    queryKey: ["my-financial-results", year, month ?? "year"],
    enabled,
    queryFn: async (): Promise<FinancialOwnResult[]> => {
      const { data, error } = await db.rpc("my_financial_results", {
        _year: year,
        _month: month ?? null,
      });
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        payment_id: String(row.payment_id),
        sale_id: String(row.sale_id),
        property_code: String(row.property_code),
        sale_date: String(row.sale_date),
        payment_status: row.payment_status as FinancialPaymentStatus,
        paid_at: row.paid_at ?? null,
        roles: Array.isArray(row.roles) ? row.roles.map(String) : [],
        own_amount: Number(row.own_amount),
      }));
    },
  });
}

export function useMyFinancialRoleTotals(year: number, month: number, enabled = true) {
  return useQuery({
    queryKey: ["my-financial-role-totals", year, month],
    enabled,
    queryFn: async (): Promise<
      Array<{ role: "venda" | "captacao" | "coordenacao" | "gerencia"; amount: number }>
    > => {
      const { data, error } = await db.rpc("my_financial_role_totals", {
        _year: year,
        _month: month,
      });
      if (error) throw error;
      return (data ?? []).map((row: any) => ({ role: row.role, amount: Number(row.amount) }));
    },
  });
}

export function useFinancialResetHistory(enabled = true) {
  return useQuery({
    queryKey: ["financial-resets"],
    enabled,
    queryFn: async (): Promise<FinancialResetAudit[]> => {
      const { data, error } = await db
        .from("financial_payment_resets")
        .select("*")
        .order("reset_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map(normalizeReset);
    },
  });
}

export function useGenerateFinancialAuthorization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      saleId,
      commissionPct,
      sellerPrizeAmount,
      captorBrokerId,
      captorBroker2Id,
      managerBrokerId,
    }: {
      saleId: string;
      commissionPct: number;
      sellerPrizeAmount?: number;
      captorBrokerId: string;
      captorBroker2Id?: string | null;
      managerBrokerId: string;
    }): Promise<FinancialPayment> => {
      const { data, error } = await db.rpc("generate_financial_authorization", {
        _sale_id: saleId,
        _commission_pct: commissionPct,
        _captor_broker_id: captorBrokerId,
        _manager_broker_id: managerBrokerId,
        _captor_broker_2_id: captorBroker2Id ?? null,
        _seller_prize_amount: sellerPrizeAmount ?? 0,
      });
      if (error) throw error;
      const payment = await fetchPaymentById(String(data));
      await triggerWebPush({ event: "payment_authorization", payment_id: payment.id });
      return payment;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["financial-payments"] });
      void qc.invalidateQueries({ queryKey: ["my-financial-results"] });
      void qc.invalidateQueries({ queryKey: ["sales"] });
    },
  });
}

export function useSignFinancialAuthorization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (saleId: string): Promise<FinancialPayment> => {
      const { data, error } = await db.rpc("sign_financial_authorization", { _sale_id: saleId });
      if (error) throw error;
      return fetchPaymentById(String(data));
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["financial-payments"] });
    },
  });
}

export function useAuthorizeFinancialPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (saleId: string): Promise<FinancialPayment> => {
      const { data, error } = await db.rpc("authorize_financial_payment", { _sale_id: saleId });
      if (error) throw error;
      const payment = await fetchPaymentById(String(data));
      await triggerWebPush({ event: "payment_paid", payment_id: payment.id });
      return payment;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["financial-payments"] });
      void qc.invalidateQueries({ queryKey: ["my-financial-results"] });
      void qc.invalidateQueries({ queryKey: ["sales"] });
    },
  });
}

export function useResetFinancialPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (saleId: string): Promise<string> => {
      const { data, error } = await db.rpc("reset_financial_payment", { _sale_id: saleId });
      if (error) throw error;
      return String(data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["financial-payments"] });
      void qc.invalidateQueries({ queryKey: ["financial-resets"] });
      void qc.invalidateQueries({ queryKey: ["my-financial-results"] });
      void qc.invalidateQueries({ queryKey: ["sales"] });
    },
  });
}

/** Alias mantido para compatibilidade com código/builds anteriores. */
export const useRegisterFinancialPayment = useAuthorizeFinancialPayment;
