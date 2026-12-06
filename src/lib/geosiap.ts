import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { NAO_CONSTA } from "../../supabase/functions/_shared/geosiap/constants";
import type { ContatoStatus, ContatoVendedor, ResultadoGeoSiap, SituacaoDebitos } from "../../supabase/functions/_shared/geosiap/portal";
import type { ResumoCertidao, ResumoSecao, ResumoValor } from "../../supabase/functions/_shared/geosiap/resumo";

export { NAO_CONSTA };
export type { ContatoStatus, ContatoVendedor, ResultadoGeoSiap, ResumoCertidao, ResumoSecao, ResumoValor, SituacaoDebitos };
export type ResultadoGeoSiapOk = Extract<ResultadoGeoSiap, { ok: true }>;

export type GeoSiapErrorCode =
  | "sessao_invalida" | "sem_permissao" | "dados_invalidos" | "inscricao_desconhecida" | "sem_credenciais" | "credenciais_invalidas"
  | "limite_por_hora" | "portal_indisponivel" | "chave_ausente" | "erro_interno" | "rede";

/** Erro da função geosiap-extract, com o código que a tela usa para decidir o que mostrar (ex.: pedir o login do ITBI). */
export class GeoSiapError extends Error {
  constructor(message: string, readonly code: GeoSiapErrorCode) {
    super(message);
  }
  get needsCredentials() {
    return this.code === "sem_credenciais" || this.code === "credenciais_invalidas";
  }
}

async function callGeoSiap<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("geosiap-extract", { body });
  if (!error) return data as T;
  // FunctionsHttpError traz a resposta original em `context`; é nela que está o código e a mensagem em português.
  const context = (error as { context?: Response }).context;
  const payload = (await context?.json?.().catch(() => null)) as { code?: GeoSiapErrorCode; error?: string } | null;
  throw new GeoSiapError(payload?.error ?? "Não foi possível falar com o servidor. Confira sua internet e tente de novo.", payload?.code ?? "rede");
}

/** Consulta UMA inscrição da base municipal. O resultado fica só na memória da tela; o servidor não o grava. */
export function useExtractGeoSiap(userId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { inscricao: string; ano: string; incluirItbi: boolean }) => callGeoSiap<ResultadoGeoSiap>(input),
    onSettled: () => {
      // Esses painéis são auxiliares; não devem manter a ficha em "consultando"
      // depois que a Prefeitura já devolveu os dados do imóvel.
      void queryClient.invalidateQueries({ queryKey: ["active-capture-query-count-today", userId] });
      void queryClient.invalidateQueries({ queryKey: ["active-capture-query-log", userId] });
    },
  });
}

/** O portal escreve "Não consta" quando o campo está vazio. */
export const hasContactValue = (value: string | null | undefined): value is string => Boolean(value) && value !== NAO_CONSTA;

export { parseAreaM2 } from "@/lib/geosiapFicha";
