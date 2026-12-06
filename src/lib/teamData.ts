// Leitura de vendas e locações para o gerente sem expor comissão (docs/PRIVACIDADE_DADOS.md).
// A tabela devolve o que a conta já podia ler (próprias participações, gestor, secretária, jurídico...). A visão da equipe
// (team_sales / team_rentals) só devolve linhas ao gerente e não tem as colunas de comissão. Une as duas por id; a linha da
// tabela vence (é a participação do próprio gerente, com o que ele pode ver).

type Row = Record<string, unknown> & { id: string };
type Result = PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;

export async function selectWithTeam(table: string, teamView: string, build: (table: string) => Result, orderBy: string): Promise<Row[]> {
  const [own, team] = await Promise.all([build(table), build(teamView)]);
  if (own.error) throw own.error;
  // A visão da equipe só devolve linhas ao gerente. Se ela falhar, não escondemos: o erro é registrado e a tela mostra só o que a tabela devolveu.
  if (team.error) console.error(`Visão ${teamView} indisponível: os números da equipe podem estar incompletos.`, team.error);
  const merged = new Map<string, Row>();
  for (const row of team.error ? [] : (team.data ?? [])) merged.set(row.id, row);
  for (const row of own.data ?? []) merged.set(row.id, row);
  return [...merged.values()].sort((a, b) => String(b[orderBy] ?? "").localeCompare(String(a[orderBy] ?? "")));
}
