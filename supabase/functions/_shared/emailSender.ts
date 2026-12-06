// O provedor de e-mail (Resend) só entrega a partir de um domínio verificado: com remetente de e-mail gratuito todo envio volta
// com erro 403 ("The gmail.com domain is not verified"). Nesse caso o canal é tratado como indisponível, e a tela oferece o envio manual.
const PUBLIC_MAILBOXES = new Set(["gmail.com", "googlemail.com", "hotmail.com", "outlook.com", "live.com", "msn.com", "yahoo.com", "yahoo.com.br", "icloud.com", "uol.com.br", "bol.com.br", "terra.com.br", "ig.com.br"]);

/** Aceita "nome@dominio" ou "Nome <nome@dominio>". */
export function isDeliverableSender(from: string | null | undefined): boolean {
  const address = (from ?? "").match(/<([^<>]+)>\s*$/)?.[1] ?? from ?? "";
  const domain = address.trim().toLowerCase().match(/^[^\s@<>]+@([a-z0-9.-]+\.[a-z]{2,})$/)?.[1];
  return Boolean(domain) && !PUBLIC_MAILBOXES.has(domain!);
}
