// Textos prontos (português) dos modelos de mensagem da assinatura eletrônica e regras de envio. Sem rede, para ser testado.
// Os modelos de WhatsApp precisam ser cadastrados e aprovados na Meta com ESTES nomes e textos (docs/ASSINATURA_PROVEDORES.md).
export type OutboxKind = "invite" | "reminder" | "completed";
export type Channel = "whatsapp" | "email";

export const WHATSAPP_TEMPLATES: Record<OutboxKind, { name: string; body: string; params: string[] }> = {
  invite: { name: "eleve_assinatura_convite", params: ["nome", "documento", "remetente"], body: "Olá, {{1}}! {{3}}, da ELEVE Gestão Imobiliária, enviou o documento \"{{2}}\" para você assinar pelo celular. O link e o código de acesso chegam em mensagens separadas. Leva cerca de 3 minutos." },
  reminder: { name: "eleve_assinatura_lembrete", params: ["nome", "documento", "prazo"], body: "Olá, {{1}}! Lembrete: o documento \"{{2}}\" ainda aguarda a sua assinatura. O prazo vai até {{3}}. Se precisar de ajuda, fale com o corretor que enviou." },
  completed: { name: "eleve_assinatura_concluida", params: ["nome", "documento"], body: "Olá, {{1}}! Todos assinaram o documento \"{{2}}\". A sua cópia com o certificado de assinatura está disponível no mesmo link de assinatura, informando seu CPF e código." },
};

export const EMAIL_SUBJECTS: Record<OutboxKind, (params: Record<string, string>) => string> = {
  invite: (p) => `Documento para assinar: ${p.documento ?? ""}`.trim(),
  reminder: (p) => `Lembrete: falta a sua assinatura em ${p.documento ?? "um documento"}`,
  completed: (p) => `Documento assinado por todos: ${p.documento ?? ""}`.trim(),
};

/** Preenche {{1}}, {{2}}... na ordem dos parâmetros do modelo. */
export function renderTemplate(kind: OutboxKind, params: Record<string, string>): string {
  const spec = WHATSAPP_TEMPLATES[kind];
  return spec.params.reduce((text, key, index) => text.split(`{{${index + 1}}}`).join((params[key] ?? "").slice(0, 160)), spec.body);
}

/** Telefone para a API da Meta: só dígitos, com DDI 55 quando vier sem. */
export function normalizeWhatsApp(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 200;

/** Espera entre tentativas (minutos): 5, 30, 180; depois a mensagem vira "failed". */
export const RETRY_MINUTES = [5, 30, 180];
export const nextAttemptDelay = (attempts: number): number | null => (attempts < RETRY_MINUTES.length ? RETRY_MINUTES[attempts]! : null);
