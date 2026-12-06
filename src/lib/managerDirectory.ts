import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type DirectoryPerson = { id: string; name: string };

/** Gerentes e gestores cadastrados (só nome e id): as únicas pessoas que o campo "Gerentes responsáveis" oferece. */
export function useManagerDirectory(enabled: boolean) {
  return useQuery({
    queryKey: ["verified-manager-directory"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<DirectoryPerson[]> => {
      const { data, error } = await (supabase as any).rpc("verified_manager_directory");
      if (error) throw error;
      return (data ?? []) as DirectoryPerson[];
    },
  });
}

/**
 * Opções do campo de gerentes: gerentes e gestores, mais quem já estava marcado (uma proposta ou venda antiga pode ter
 * outra pessoa selecionada; ela continua visível para poder ser desmarcada, mas ninguém novo fora da lista entra).
 */
export function managerOptions(managers: DirectoryPerson[], everyone: DirectoryPerson[], selectedIds: string[]): DirectoryPerson[] {
  const known = new Set(managers.map((person) => person.id));
  return [...managers, ...everyone.filter((person) => selectedIds.includes(person.id) && !known.has(person.id))];
}
