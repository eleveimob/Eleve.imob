import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { selectWithTeam } from "./teamData";
import type { Rental, RentalInput, RentalStatus } from "./rentalRules";

export * from "./rentalRules";

// Locações ficam fora de sales: não entram no VGV nem nos rankings de venda.
const db = supabase as any;

async function fetchRentals(team = false): Promise<Rental[]> {
  // Só a gerência pede a visão da equipe (team_rentals, sem comissão); no resto o gerente vê apenas as próprias locações.
  const build = (table: string) => db.from(table).select("*").order("contract_date", { ascending: false });
  const data = team ? await selectWithTeam("rentals", "team_rentals", build, "contract_date") : (await build("rentals").then((res: { data: unknown[] | null; error: unknown }) => { if (res.error) throw res.error; return res.data ?? []; })) as Array<Record<string, unknown>>;
  return data.map((r: any) => ({
    ...r,
    rent_value: Number(r.rent_value),
    commission_amount: r.commission_amount == null ? null : Number(r.commission_amount),
    partner_broker_ids: r.partner_broker_ids ?? [],
    captor_broker_ids: r.captor_broker_ids ?? [],
    manager_broker_ids: r.manager_broker_ids ?? [],
  }));
}

export type RentalCaptureOption = { id: string; property_code: string; rent_value: number | null; broker_id: string; co_broker_ids: string[] };

/** Captações de locação aprovadas (o RLS limita o que cada cargo vê): origem possível de uma locação. */
export function useRentalCaptures(enabled = true) {
  return useQuery({
    queryKey: ["captures", "rental-approved"],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<RentalCaptureOption[]> => {
      const { data, error } = await db.from("property_captures").select("id, property_code, rent_value, broker_id, co_broker_ids").eq("purpose", "rental").eq("approval_status", "approved").order("captured_at", { ascending: false }).limit(300);
      if (error) return [];
      return (data ?? []).map((row: any) => ({ id: row.id, property_code: String(row.property_code), rent_value: row.rent_value == null ? null : Number(row.rent_value), broker_id: row.broker_id, co_broker_ids: row.co_broker_ids ?? [] }));
    },
  });
}

export function useRentals(options: { team?: boolean } = {}) {
  const team = options.team === true;
  return useQuery({ queryKey: team ? ["rentals", "team"] : ["rentals"], queryFn: () => fetchRentals(team), staleTime: 30_000 });
}

export function useSaveRental() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, contractFile, ...body }: RentalInput & { id?: string; contractFile?: File | null }) => {
      const payload: Record<string, unknown> = { ...body };
      let uploaded: string | null = null;
      if (contractFile) {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) throw new Error("Sua sessão não está ativa. Entre novamente antes de anexar o contrato.");
        const safe = contractFile.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-90);
        const path = `${auth.user.id}/rental/${crypto.randomUUID()}/${Date.now()}-${safe}`;
        const { error: uploadError } = await (supabase as any).storage.from("sale-contracts").upload(path, contractFile, { contentType: contractFile.type || "application/pdf", upsert: false });
        if (uploadError) throw new Error(`Não foi possível anexar o contrato: ${uploadError.message}`);
        uploaded = path;
        payload.contract_path = path;
        payload.contract_name = contractFile.name.slice(0, 200);
      }
      const write = (row: Record<string, unknown>) => (id ? db.from("rentals").update(row).eq("id", id).select("id").single() : db.from("rentals").insert(row).select("id").single());
      // Nunca grave uma locação assinada removendo silenciosamente a referência
      // ao contrato quando uma atualização de esquema falhar.
      const { data, error } = await write(payload);
      if (error) {
        if (uploaded) await (supabase as any).storage.from("sale-contracts").remove([uploaded]).catch(() => undefined);
        throw error;
      }
      return String(data?.id ?? id ?? "");
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["rentals"] }),
  });
}

export function useUpdateRentalStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: RentalStatus }) => {
      const { error } = await db.from("rentals").update({ status }).eq("id", id).select("id").single();
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["rentals"] }),
  });
}

export function useDeleteRental() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("rentals").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["rentals"] }),
  });
}
