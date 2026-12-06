/** A cota de envio do Auth é global ao projeto: repetir não resolve. */
export function isAuthEmailSendLimit(error: unknown): boolean {
  const cause = error as { code?: unknown; message?: unknown } | null;
  const code = typeof cause?.code === "string" ? cause.code.toLowerCase() : "";
  const message = error instanceof Error ? error.message.toLowerCase() : typeof cause?.message === "string" ? cause.message.toLowerCase() : "";
  return code === "over_email_send_rate_limit"
    || message.includes("over_email_send_rate_limit")
    || message.includes("email rate limit exceeded")
    || message.includes("email_send_rate_limit");
}

/** Traduz as mensagens de erro do serviço de login para português claro. */
export function authErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const text = raw.toLowerCase();
  if (!text) return fallback;

  // A opção shouldCreateUser:false bloqueia OTP para contas inexistentes.
  // Nunca apresentar mensagens internas do Supabase nem permitir cadastro
  // automático para simular privilégios administrativos.
  if (text.includes("signups not allowed for otp") || text.includes("otp_disabled")) {
    return "Não foi possível enviar o link de acesso. A conta precisa estar previamente habilitada no Supabase usado pela ELEVE. Solicite a ativação ao administrador.";
  }
  if (text.includes("signups not allowed") || text.includes("signup_disabled")) {
    return "Novos cadastros estão desativados neste projeto. Solicite um convite ao administrador da ELEVE.";
  }
  if (text.includes("email provider is disabled") || text.includes("email signups are disabled")) {
    return "O acesso por e-mail não está habilitado no Supabase deste sistema. O administrador precisa revisar as configurações de autenticação.";
  }
  if (text.includes("invalid login credentials")) return "E-mail ou senha incorretos.";
  if (text.includes("email not confirmed")) return "O Supabase ainda exige confirmação por e-mail nesta conta. A administração precisa desativar Confirm Email e regularizar o cadastro, sem alterar a aprovação do gestor.";
  if (text.includes("already registered") || text.includes("already been registered")) {
    return "Este e-mail já possui conta. Entre ou use \"Esqueci minha senha\".";
  }
  if (text.includes("pwned") || text.includes("known to be weak") || text.includes("easy to guess") || text.includes("leaked")) {
    return "Esta senha é fraca ou já apareceu em vazamentos de dados. Escolha outra, mais longa e única.";
  }
  if (text.includes("should be at least") || text.includes("password is too short")) return "A senha deve ter pelo menos 8 caracteres.";
  if (text.includes("different from the old") || text.includes("same as the old")) return "A nova senha precisa ser diferente da anterior.";
  if (isAuthEmailSendLimit(error)) {
    return "Cadastro não concluído: o serviço de e-mails da ELEVE atingiu o limite de envio. O gestor precisa configurar SMTP próprio no Supabase. Não repita o cadastro seguidamente.";
  }
  if (text.includes("rate limit") || text.includes("too many") || text.includes("security purposes")) {
    return "Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.";
  }
  if (text.includes("session") && (text.includes("missing") || text.includes("expired") || text.includes("not found"))) {
    return "Sua sessão expirou. Entre novamente.";
  }
  // HTTP 530 normalmente é devolvido pelo provedor de e-mail/relay durante o
  // disparo da recuperação. O app continua disponível; somente o envio precisa
  // ser tentado novamente após a normalização do serviço de e-mail.
  if (text.includes("http 530") || text.includes("status 530") || text.includes("error 530") || text.includes("origin is unreachable")) {
    return "O serviço de envio de e-mails está temporariamente indisponível. Aguarde alguns minutos e tente novamente.";
  }
  if (text.includes("failed to fetch") || text.includes("network")) return "Sem conexão com o servidor. Verifique sua internet e tente de novo.";
  if (text.includes("invalid email") || text.includes("unable to validate email")) return "Informe um e-mail válido.";
  return raw || fallback;
}
