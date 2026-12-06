// Regras puras da criação das contas dos corretores (sem rede, para serem testadas).

export const normalizeEmail = (value: unknown) => String(value ?? "").trim().toLowerCase();

export const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;

export type BrokerRow = { id: string; name: string; email: string | null; active: boolean };
export type ProfileRow = { id: string; email: string | null; broker_id: string | null };

export type AccountPlan =
  | { broker: BrokerRow; action: "create"; email: string }
  | { broker: BrokerRow; action: "linked"; email: string; profileId: string }
  | { broker: BrokerRow; action: "pending"; email: string; reason: string };

/** Decide, para cada corretor ativo, se a conta já existe, se deve ser criada ou se fica pendente para o gestor. */
export function planAccounts(brokers: BrokerRow[], profiles: ProfileRow[]): AccountPlan[] {
  const byBroker = new Map(profiles.filter((p) => p.broker_id).map((p) => [p.broker_id!, p]));
  const byEmail = new Map(profiles.map((p) => [normalizeEmail(p.email), p]));
  const emailCount = new Map<string, number>();
  for (const b of brokers) {
    const email = normalizeEmail(b.email);
    if (email) emailCount.set(email, (emailCount.get(email) ?? 0) + 1);
  }

  return brokers
    .filter((b) => b.active)
    .map((broker): AccountPlan => {
      const email = normalizeEmail(broker.email);
      const linked = byBroker.get(broker.id);
      if (linked) return { broker, action: "linked", email: normalizeEmail(linked.email), profileId: linked.id };
      if (!email) return { broker, action: "pending", email, reason: "Corretor sem e-mail." };
      if (!isValidEmail(email)) return { broker, action: "pending", email, reason: "E-mail inválido." };
      if ((emailCount.get(email) ?? 0) > 1) return { broker, action: "pending", email, reason: "E-mail repetido em mais de um corretor." };
      const sameEmail = byEmail.get(email);
      if (sameEmail) {
        return { broker, action: "pending", email, reason: sameEmail.broker_id ? "O e-mail já é de uma conta ligada a outro corretor." : "Já existe uma conta com este e-mail, sem corretor ligado." };
      }
      return { broker, action: "create", email };
    });
}
