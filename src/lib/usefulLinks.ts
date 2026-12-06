import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
const KEY = ["useful-links"] as const;

export type UsefulLink = { id: string; title: string; description: string | null; url: string; position: number; logo_url?: string | null };

export function linkHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Logos oficiais guardados no próprio sistema (não dependem de serviço externo). */
const OFFICIAL_LOGOS: Array<[RegExp, string]> = [
  [/tabeliaocaragua\.com\.br$/, "/links/tabeliao-caraguatatuba.png"],
  [/caraguatatuba\.(geosiap\.net\.br|sp\.gov\.br)$/, "/links/prefeitura-caraguatatuba.svg"],
  [/(^|\.)edp(online)?\.com\.br$/, "/links/edp.svg"],
  [/(^|\.)sabesp\.com\.br$/, "/links/sabesp.png"],
  [/(^|\.)caixa\.gov\.br$/, "/links/caixa.svg"],
  [/(^|\.)onr\.org\.br$/, "/links/registradores.png"],
];

/** Logo do site, em ordem de preferência: o informado pelo gestor, o oficial guardado no sistema e os ícones públicos do domínio. */
export function linkLogoCandidates(url: string, custom?: string | null) {
  const host = linkHost(url);
  const official = OFFICIAL_LOGOS.find(([pattern]) => pattern.test(host))?.[1];
  return [
    custom && /^(https?:\/\/|\/)/.test(custom) ? custom : null,
    official ?? null,
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`,
    `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`,
  ].filter((item): item is string => Boolean(item));
}

/** Compatibilidade: primeiro logo disponível. */
export function linkLogo(url: string) {
  return linkLogoCandidates(url)[0]!;
}

export function useUsefulLinks() {
  return useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<UsefulLink[]> => {
      const { data, error } = await db.from("useful_links").select("*").order("position");
      if (error) throw error;
      return (data ?? []) as UsefulLink[];
    },
  });
}

export function useSaveUsefulLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id?: string; title: string; description: string; url: string; position?: number; logoUrl?: string; hadLogo?: boolean }) => {
      const title = input.title.trim();
      const url = input.url.trim();
      if (!title) throw new Error("Informe o nome do site.");
      if (!/^https?:\/\//i.test(url)) throw new Error("O endereço precisa começar com http:// ou https://");
      const values: Record<string, unknown> = { title: title.slice(0, 120), description: input.description.trim().slice(0, 300) || null, url: url.slice(0, 600) };
      const logo = (input.logoUrl ?? "").trim();
      if (logo && !/^https?:\/\//i.test(logo)) throw new Error("O endereço do logo precisa começar com http:// ou https://");
      // Só envia o logo quando foi informado (ou removido), para funcionar mesmo antes do SQL novo.
      if (logo || input.hadLogo) values.logo_url = logo.slice(0, 600) || null;
      const query = input.id
        ? db.from("useful_links").update(values).eq("id", input.id)
        : db.from("useful_links").insert({ ...values, position: input.position ?? 0 });
      const { error } = await query;
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useDeleteUsefulLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("useful_links").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useSwapUsefulLinks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ a, b }: { a: UsefulLink; b: UsefulLink }) => {
      const first = await db.from("useful_links").update({ position: b.position }).eq("id", a.id);
      if (first.error) throw first.error;
      const second = await db.from("useful_links").update({ position: a.position }).eq("id", b.id);
      if (second.error) throw second.error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}
