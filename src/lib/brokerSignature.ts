import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type PublicBrokerSignatureLink = {
  status: "pending" | "submitted";
  brokerId: string;
  brokerName: string;
  expiresAt: string;
};

export function useCreateBrokerSignatureLink() {
  return useMutation({
    mutationFn: async (brokerId: string): Promise<string> => {
      const { data, error } = await db.rpc("create_broker_signature_link", { _broker_id: brokerId });
      if (error) throw error;
      return data as string;
    },
  });
}

export async function fetchPublicBrokerSignatureLink(code: string): Promise<PublicBrokerSignatureLink | null> {
  const { data, error } = await db.rpc("get_public_broker_signature_link", { _code: code });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return { status: row.status, brokerId: row.broker_id, brokerName: row.broker_name, expiresAt: row.expires_at };
}

/** Uploads the drawn PNG to a file that belongs to this exact link (the storage
 * RLS policy only allows that path while the link is pending and unexpired),
 * then confirms the link server-side, which points the broker at that file. */
export async function submitBrokerSignatureLink(code: string, brokerId: string, signatureDataUrl: string): Promise<void> {
  const blob = await fetch(signatureDataUrl).then((response) => response.blob());
  const normalizedCode = code.trim().toUpperCase();
  const path = `${brokerId}/link-${normalizedCode}.png`;
  const { error: uploadError } = await db.storage
    .from("broker-authorization-signatures")
    .upload(path, blob, { contentType: "image/png", upsert: false });
  // A repeated attempt (e.g. the confirmation failed on a weak connection) finds the
  // file already there; the link still points at it, so just confirm again.
  const alreadyUploaded = /already exists|duplicate/i.test(String(uploadError?.message ?? ""));
  if (uploadError && !alreadyUploaded) throw uploadError;

  const { error } = await db.rpc("submit_broker_signature_link", { _code: code });
  if (error) throw error;
}

/** Polls a just-created signature link until the phone submits it, so the
 * desktop dialog can update itself without the broker having to refresh. */
export function useBrokerSignatureLinkStatus(code: string | null, onSubmitted: () => void) {
  return useQuery({
    queryKey: ["broker-signature-link-status", code],
    queryFn: async (): Promise<PublicBrokerSignatureLink | null> => {
      if (!code) return null;
      const result = await fetchPublicBrokerSignatureLink(code);
      if (result?.status === "submitted") onSubmitted();
      return result;
    },
    enabled: Boolean(code),
    refetchInterval: (query) => (query.state.data?.status === "submitted" ? false : 3000),
  });
}
