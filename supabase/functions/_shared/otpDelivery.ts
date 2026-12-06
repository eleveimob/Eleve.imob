// Envio de mensagens ao cliente: WhatsApp pela API oficial da Meta e e-mail pelo Resend.
// Segredos (os mesmos do esign-dispatch): WHATSAPP_ESIGN_TOKEN, WHATSAPP_ESIGN_PHONE_ID, RESEND_API_KEY, ESIGN_EMAIL_FROM.
// Modelos do WhatsApp (pt_BR): o do LINK em WHATSAPP_PROPOSAL_LINK_TEMPLATE (padrão eleve_proposta_link, categoria Utilidade, 3 variáveis: corretor, imóvel, link)
// e o do CÓDIGO em WHATSAPP_OTP_TEMPLATE (padrão eleve_codigo_assinatura, categoria Autenticação, código no corpo e no botão "Copiar código").
// Sem os segredos o canal fica indisponível e o corretor segue enviando à mão (assinatura simples); nunca se finge uma entrega que não aconteceu.

import { isDeliverableSender } from "./emailSender.ts";

export type OtpChannel = "whatsapp" | "email";

export function otpChannelsAvailable(): { whatsapp: boolean; email: boolean } {
  return {
    whatsapp: Boolean(Deno.env.get("WHATSAPP_ESIGN_TOKEN") && Deno.env.get("WHATSAPP_ESIGN_PHONE_ID")),
    email: Boolean(Deno.env.get("RESEND_API_KEY") && isDeliverableSender(Deno.env.get("ESIGN_EMAIL_FROM"))),
  };
}

/** Telefone brasileiro só com dígitos, com o 55 na frente. */
export function whatsappNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const national = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  return national.length === 10 || national.length === 11 ? `55${national}` : null;
}

export type SendResult = { ok: true } | { ok: false; error: string };

export async function sendWhatsAppTemplate(destination: string, template: string, bodyParams: string[], buttonParam?: string): Promise<SendResult> {
  try {
    const token = Deno.env.get("WHATSAPP_ESIGN_TOKEN"), phoneId = Deno.env.get("WHATSAPP_ESIGN_PHONE_ID");
    const to = whatsappNumber(destination);
    if (!token || !phoneId) return { ok: false, error: "WhatsApp indisponível." };
    if (!to) return { ok: false, error: "Telefone inválido." };
    const components: unknown[] = [{ type: "body", parameters: bodyParams.map((text) => ({ type: "text", text: text.slice(0, 600) })) }];
    if (buttonParam) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: buttonParam }] });
    const response = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name: template, language: { code: "pt_BR" }, components } }),
    });
    if (!response.ok) { console.error("whatsapp send", template, response.status, (await response.text().catch(() => "")).slice(0, 200)); return { ok: false, error: "Não foi possível enviar pelo WhatsApp." }; }
    return { ok: true };
  } catch (error) {
    console.error("whatsapp send", error instanceof Error ? error.message : error);
    return { ok: false, error: "Não foi possível enviar pelo WhatsApp." };
  }
}

export async function sendEmailText(destination: string, subject: string, text: string): Promise<SendResult> {
  try {
    const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("ESIGN_EMAIL_FROM");
    if (!key || !from || !isDeliverableSender(from)) return { ok: false, error: "E-mail indisponível." };
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from, to: [destination], subject, text }),
    });
    if (!response.ok) { console.error("email send", response.status, (await response.text().catch(() => "")).slice(0, 200)); return { ok: false, error: "Não foi possível enviar o e-mail." }; }
    return { ok: true };
  } catch (error) {
    console.error("email send", error instanceof Error ? error.message : error);
    return { ok: false, error: "Não foi possível enviar o e-mail." };
  }
}

const LINK_TEMPLATE = () => Deno.env.get("WHATSAPP_PROPOSAL_LINK_TEMPLATE") ?? "eleve_proposta_link";
const CODE_TEMPLATE = () => Deno.env.get("WHATSAPP_OTP_TEMPLATE") ?? "eleve_codigo_assinatura";

const until = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Mensagem do LINK (o código vai em outra mensagem, sempre). */
export function proposalLinkEmail(input: { name: string; broker: string; property: string; url: string; expiresAt: string }): { subject: string; text: string } {
  const first = input.name.trim().split(/\s+/)[0];
  return {
    subject: "Sua proposta para preencher e assinar | ELEVE Gestão Imobiliária",
    text: [
      `Olá${first ? `, ${first}` : ""}!`,
      "",
      `${input.broker || "Seu corretor"}, da ELEVE Gestão Imobiliária, preparou a proposta${input.property ? ` do imóvel ${input.property}` : ""} para você preencher e assinar pelo celular ou computador, com uma selfie e a assinatura na tela:`,
      "",
      input.url,
      "",
      "O código de acesso chega em outra mensagem, enviada agora. Você abre o link e digita o código antes de preencher qualquer coisa. Não compartilhe o código com ninguém.",
      `O link vale até ${until(input.expiresAt)}.`,
      "",
      "ELEVE Gestão Imobiliária",
    ].join("\n"),
  };
}

export function proposalCodeEmail(code: string): { subject: string; text: string } {
  return {
    subject: "Seu código de acesso à proposta",
    text: `Seu código de acesso é ${code}.\n\nDigite-o na página da proposta, no link que enviamos em outra mensagem. Ele é pessoal: não compartilhe com ninguém, nem com corretores.\n\nELEVE Gestão Imobiliária`,
  };
}

export const sendProposalLinkWhatsApp = (destination: string, input: { broker: string; property: string; url: string }) =>
  sendWhatsAppTemplate(destination, LINK_TEMPLATE(), [input.broker || "Seu corretor", input.property || "sua proposta", input.url]);
export const sendProposalCodeWhatsApp = (destination: string, code: string) => sendWhatsAppTemplate(destination, CODE_TEMPLATE(), [code], code);
export const sendProposalLinkEmail = (destination: string, input: Parameters<typeof proposalLinkEmail>[0]) => { const m = proposalLinkEmail(input); return sendEmailText(destination, m.subject, m.text); };
export const sendProposalCodeEmail = (destination: string, code: string) => { const m = proposalCodeEmail(code); return sendEmailText(destination, m.subject, m.text); };

/** Código de confirmação do contato (menu Assinatura eletrônica). */
export async function sendOtp(channel: OtpChannel, destination: string, code: string): Promise<SendResult> {
  if (channel === "whatsapp") return sendProposalCodeWhatsApp(destination, code);
  return sendEmailText(destination, "Seu código para assinar o documento", `Seu código de confirmação é ${code}.\n\nEle vale por 10 minutos e só pode ser usado uma vez. Digite-o na tela de assinatura para confirmar que este e-mail é seu.\n\nNão compartilhe este código com ninguém. Se você não pediu, ignore esta mensagem.\n\nELEVE Gestão Imobiliária`);
}
