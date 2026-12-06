import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type BrokerPrivateDetails = {
  broker_id: string;
  phone_primary: string;
  phone_secondary: string | null;
  birth_date: string | null;
  instagram: string | null;
  address_street: string | null;
  address_number: string | null;
  address_complement: string | null;
  address_neighborhood: string | null;
  address_city: string | null;
  address_state: string | null;
  address_zip: string | null;
  bank_name: string | null;
  bank_agency: string | null;
  bank_account: string | null;
  bank_cpf: string | null;
  creci_document_data_url: string | null;
  creci_document_name: string | null;
  creci_document_mime: string | null;
  creci_document_year: number | null;
};

export type BrokerPrivateInput = Omit<BrokerPrivateDetails, "broker_id">;

export type CompleteBrokerInput = {
  id?: string;
  public: {
    name: string;
    email: string | null;
    photo_url: string | null;
  };
  private: BrokerPrivateInput;
};

function isMissingPrivateSchema(error: any) {
  const message = String(error?.message ?? "").toLowerCase();
  return (
    error?.code === "42P01" ||
    error?.code === "PGRST205" ||
    message.includes("broker_private_details") ||
    message.includes("save_broker_complete") ||
    message.includes("manager_broker_birthdays") ||
    message.includes("schema cache")
  );
}

function normalizePrivateDetails(row: any): BrokerPrivateDetails {
  return {
    ...row,
    broker_id: String(row.broker_id),
    phone_primary: String(row.phone_primary ?? ""),
    creci_document_year: row.creci_document_year == null ? null : Number(row.creci_document_year),
  } as BrokerPrivateDetails;
}

export function useBrokerPrivateDetails(brokerId?: string | null, enabled = true) {
  return useQuery({
    queryKey: ["broker-private", brokerId ?? "new"],
    enabled: enabled && Boolean(brokerId),
    queryFn: async (): Promise<BrokerPrivateDetails | null> => {
      if (!brokerId) return null;
      const { data, error } = await db
        .from("broker_private_details")
        .select("*")
        .eq("broker_id", brokerId)
        .maybeSingle();

      if (error) {
        if (isMissingPrivateSchema(error)) return null;
        throw error;
      }

      return data ? normalizePrivateDetails(data) : null;
    },
    staleTime: 30_000,
  });
}

/** Manager-only data source used by the confidential A4 team dossier export. */
export async function fetchAllBrokerPrivateDetails(): Promise<BrokerPrivateDetails[]> {
  const { data, error } = await db
    .from("broker_private_details")
    .select("*")
    .order("broker_id");

  if (error) {
    if (isMissingPrivateSchema(error)) {
      throw new Error("O cadastro privado dos corretores ainda não foi instalado no Lovable Cloud.");
    }
    throw error;
  }

  return (data ?? []).map(normalizePrivateDetails);
}

export function useSaveCompleteBroker() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CompleteBrokerInput): Promise<string> => {
      const { data, error } = await db.rpc("save_broker_complete", {
        _broker_id: input.id ?? null,
        _public: input.public,
        _private: input.private,
      });

      if (error) {
        if (isMissingPrivateSchema(error)) {
          throw new Error("O cadastro ampliado de corretores ainda não foi instalado no Lovable Cloud. Execute o SQL desta atualização.");
        }
        throw error;
      }

      if (!data) throw new Error("O banco não retornou o corretor salvo.");
      return String(data);
    },
    onSuccess: async (brokerId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["brokers"] }),
        queryClient.invalidateQueries({ queryKey: ["broker-private", brokerId] }),
        queryClient.invalidateQueries({ queryKey: ["broker-birthdays-today"] }),
        queryClient.invalidateQueries({ queryKey: ["broker-birthdays-upcoming"] }),
        queryClient.invalidateQueries({ queryKey: ["ranking-summary"] }),
      ]);
    },
  });
}

export type BrokerBirthday = {
  broker_id: string;
  broker_name: string;
  photo_url: string | null;
  birth_date: string;
};

export type BrokerUpcomingBirthday = BrokerBirthday & {
  next_birthday: string;
  days_until: number;
};

export function useBrokerBirthdaysToday(enabled = true) {
  return useQuery({
    queryKey: ["broker-birthdays-today"],
    enabled,
    queryFn: async (): Promise<BrokerBirthday[]> => {
      const { data, error } = await db.rpc("manager_broker_birthdays_today");
      if (error) {
        if (isMissingPrivateSchema(error)) return [];
        throw error;
      }
      return (data ?? []).map((row: any) => ({
        broker_id: String(row.broker_id),
        broker_name: String(row.broker_name),
        photo_url: row.photo_url ?? null,
        birth_date: String(row.birth_date),
      }));
    },
    staleTime: 15 * 60_000,
  });
}

export function useBrokerBirthdaysUpcoming(enabled = true) {
  return useQuery({
    queryKey: ["broker-birthdays-upcoming"],
    enabled,
    queryFn: async (): Promise<BrokerUpcomingBirthday[]> => {
      const { data, error } = await db.rpc("manager_broker_birthdays_upcoming", {
        _days_ahead: 3,
      });
      if (error) {
        if (isMissingPrivateSchema(error)) return [];
        throw error;
      }

      return (data ?? []).map((row: any) => ({
        broker_id: String(row.broker_id),
        broker_name: String(row.broker_name),
        photo_url: row.photo_url ?? null,
        birth_date: String(row.birth_date),
        next_birthday: String(row.next_birthday),
        days_until: Number(row.days_until),
      }));
    },
    staleTime: 15 * 60_000,
  });
}
