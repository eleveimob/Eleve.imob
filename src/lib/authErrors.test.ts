import { describe, expect, it } from "./testCompat.ts";
import { authErrorMessage, isAuthEmailSendLimit } from "./authErrors.ts";

describe("Erros de autenticação em português", () => {
  it("não mostra mensagens internas de OTP em inglês", () => {
    const result = authErrorMessage(new Error("Signups not allowed for otp"), "Erro");
    expect(result).toContain("Supabase");
    expect(result).not.toContain("Signups not allowed");
  });
  it("apresenta a configuração de cadastro desabilitado", () => {
    expect(authErrorMessage(new Error("Signups not allowed"), "Erro")).toContain("cadastros");
  });
  it("orienta o usuário quando o SMTP atinge o limite de envio", () => {
    const text = authErrorMessage(new Error("email rate limit exceeded"), "Erro");
    expect(text).toContain("limite de envio");
    expect(text).toContain("SMTP");
  });
  it("identifica o código oficial de bloqueio de e-mails mesmo sem mensagem", () => {
    expect(isAuthEmailSendLimit({ code: "over_email_send_rate_limit" })).toBe(true);
    expect(isAuthEmailSendLimit(new Error("email rate limit exceeded"))).toBe(true);
    expect(isAuthEmailSendLimit(new Error("invalid login credentials"))).toBe(false);
  });
  it("não pede confirmação por e-mail ao usuário quando há falha do provedor", () => {
    const message = authErrorMessage(new Error("Email not confirmed"), "Erro");
    expect(message).toContain("Supabase");
    expect(message).toContain("gestor");
    expect(message).not.toContain("caixa de entrada");
  });

  it("traduz login e senha inválidos", () => {
    expect(authErrorMessage(new Error("Invalid login credentials"), "Erro")).toBe("E-mail ou senha incorretos.");
  });
});
