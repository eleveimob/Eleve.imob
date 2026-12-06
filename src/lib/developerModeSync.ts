// Modo desenvolvedor: ao ligar ou desligar, todas as abas do mesmo navegador refazem o acesso na hora (sem sair e entrar).
// O banco já avalia o modo a cada consulta; aqui só descartamos os dados guardados na memória da página.
import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

const CHANNEL = "eleve-developer-mode";

/** Esquece tudo o que estava em cache (pode ter vindo do acesso antigo) e busca de novo com o acesso atual. */
export async function resetAccessCaches(queryClient: QueryClient) {
  await queryClient.cancelQueries();
  // O que não está na tela é esquecido; o que está na tela é buscado de novo agora, com o acesso atual.
  queryClient.removeQueries({ type: "inactive" });
  await queryClient.invalidateQueries();
}

/** Avisa as outras abas abertas deste navegador. */
export function announceDeveloperModeChange() {
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage({ at: Date.now() });
    channel.close();
  } catch {
    /* sem BroadcastChannel: as outras abas se atualizam ao voltar o foco */
  }
}

/** Escuta o aviso de outras abas e refaz o acesso aqui. */
export function useDeveloperModeSync() {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = () => void resetAccessCaches(queryClient);
    return () => channel.close();
  }, [queryClient]);
}
