import { loginWaitSeconds, registerLoginFailure, registerLoginSuccess } from "@/lib/sessionGuard";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase, supabaseSetupIssue } from "@/integrations/supabase/client";
import { authErrorMessage, isAuthEmailSendLimit } from "@/lib/authErrors";
import { startPagePath } from "@/lib/preferences";
import { passwordProblem } from "../../supabase/functions/signup/rules";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Gestão imobiliária | ELEVE" },
      { name: "description", content: "Acesso à plataforma de gestão imobiliária da ELEVE Gestão Imobiliária." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Gestão imobiliária | ELEVE" },
      { property: "og:description", content: "Gestão imobiliária da ELEVE: vendas, propostas, imóveis, corretores e resultados." },
    ],
  }),
  component: AuthPage,
});

type AuthMode = "signin" | "signup" | "forgot" | "reset";
type RecoveryStatus = "idle" | "checking" | "ready" | "invalid";
type ResetStage = "waiting" | "authorized" | "expired" | "done";

const TICKET_KEY = "eleve:reset-ticket";
const readTicket = (): { email: string; ticket: string } | null => {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(TICKET_KEY) ?? "null") as { email?: string; ticket?: string; at?: number } | null;
    return saved?.email && saved.ticket && Date.now() - (saved.at ?? 0) < 60 * 60_000 ? { email: saved.email, ticket: saved.ticket } : null;
  } catch { return null; }
};
const saveTicket = (value: { email: string; ticket: string } | null) => {
  try {
    if (value) window.sessionStorage.setItem(TICKET_KEY, JSON.stringify({ ...value, at: Date.now() }));
    else window.sessionStorage.removeItem(TICKET_KEY);
  } catch { /* sem armazenamento: o pedido só não sobrevive a recarregar a página */ }
};

function PasswordInput({ className, ...props }: React.ComponentProps<typeof Input>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={visible ? "text" : "password"} className={cn(className, "pr-12")} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
        aria-pressed={visible}
        className="absolute right-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-white/40 transition-colors duration-200 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500"
      >
        {visible ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

function Architecture() {
  return (
    <svg aria-hidden="true" viewBox="0 0 800 900" preserveAspectRatio="xMaxYMax slice" className="pointer-events-none absolute inset-0 h-full w-full text-foreground">
      <g fill="none" stroke="currentColor" strokeOpacity="0.1">
        <circle cx="700" cy="720" r="120" />
        <circle cx="700" cy="720" r="220" />
        <circle cx="700" cy="720" r="320" />
        <circle cx="700" cy="720" r="420" />
        <circle cx="700" cy="720" r="520" />
      </g>
      <path d="M700 720 L790 570 L610 570Z" fill="none" stroke="#1f3a68" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="700" cy="720" r="44" fill="#1f3a68" />
    </svg>
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const leaving = useRef(false);
  // Entra no sistema uma única vez e sem o "acesso" antigo (vazio, de antes do login) guardado em cache: ele fazia a tela voltar para o login em ciclo.
  const enter = () => {
    if (leaving.current) return;
    leaving.current = true;
    queryClient.removeQueries({ queryKey: ["current-access"] });
    void navigate({ to: startPagePath(), replace: true }).finally(() => { leaving.current = false; setDone(false); });
  };
  const [mode, setMode] = useState<AuthMode>("signin");
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatus>("idle");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);
  const [resetCode, setResetCode] = useState("");
  const [ticket, setTicket] = useState<string | null>(null);
  const [stage, setStage] = useState<ResetStage>("waiting");
  const [useCode, setUseCode] = useState(false);
  const [emailSendBlocked, setEmailSendBlocked] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const setupIssue = supabaseSetupIssue();

  useEffect(() => {
    // Missing backend configuration must not crash the entire login screen.
    if (setupIssue) return;
    let cancelled = false;
    let retryTimer: number | undefined;

    const recoveryRequested = new URLSearchParams(window.location.search).get("recovery") === "1";

    if (recoveryRequested) {
      setMode("reset");
      setRecoveryStatus("checking");
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;

      if (event === "PASSWORD_RECOVERY" || (recoveryRequested && session)) {
        setMode("reset");
        setRecoveryStatus("ready");
        return;
      }

      if (!recoveryRequested && session && event === "SIGNED_IN") {
        // O sistema confere a sessão ao abrir (e o banco, em toda consulta): entra direto, sem mais uma ida ao servidor.
        enter();
      }
    });

    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;

      if (!recoveryRequested) {
        if (data.session) enter();
        return;
      }

      if (data.session) {
        setRecoveryStatus("ready");
        return;
      }

      retryTimer = window.setTimeout(() => {
        void supabase.auth.getSession().then(({ data: retryData }) => {
          if (cancelled) return;
          setRecoveryStatus(retryData.session ? "ready" : "invalid");
        });
      }, 1200);
    })();

    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      authListener.subscription.unsubscribe();
    };
  }, [navigate, setupIssue]);

  // Pedido de nova senha em andamento: consulta a autorização do gestor a cada poucos segundos.
  useEffect(() => {
    if (mode !== "forgot" || !forgotSent || !ticket || stage !== "waiting") return;
    let stop = false;
    const target = email.trim().toLowerCase();
    const tick = async () => {
      const { data } = await supabase.functions.invoke("signup", { body: { action: "reset_status", email: target, ticket } });
      const state = (data as { state?: string } | null)?.state;
      if (!stop && (state === "authorized" || state === "expired" || state === "done")) setStage(state);
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 4000);
    return () => { stop = true; window.clearInterval(timer); };
  }, [mode, forgotSent, ticket, stage, email]);

  // Se a página for recarregada no meio do pedido, retoma de onde parou.
  useEffect(() => {
    const saved = readTicket();
    if (!saved || new URLSearchParams(window.location.search).get("recovery") === "1") return;
    setMode("forgot"); setEmail(saved.email); setTicket(saved.ticket); setForgotSent(true); setStage("waiting");
  }, []);

  function goTo(nextMode: AuthMode) {
    setMode(nextMode);
    setLoading(false);
    setForgotSent(false);
    setTicket(null);
    setStage("waiting");
    setUseCode(false);
    saveTicket(null);
    setResetCode("");
    setEmailSendBlocked(false);
    setFormError(null);
    setPassword("");
    setConfirmPassword("");

    if (nextMode !== "reset" && window.location.search.includes("recovery=1")) {
      window.history.replaceState({}, "", "/auth");
      setRecoveryStatus("idle");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (setupIssue) {
      setFormError(setupIssue);
      return;
    }
    setLoading(true);
    setEmailSendBlocked(false);
    setFormError(null);

    try {
      if (mode === "signin") {
        const wait = loginWaitSeconds();
        if (wait > 0) throw new Error(`Muitas tentativas incorretas. Aguarde ${wait >= 60 ? `${Math.ceil(wait / 60)} minuto(s)` : `${wait} segundo(s)`} para tentar de novo.`);
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          const failure = registerLoginFailure();
          if (failure.waitSeconds > 0) throw new Error(`${authErrorMessage(error, "E-mail ou senha incorretos.")} Nova tentativa em ${failure.waitSeconds} segundos.`);
          throw error;
        }
        registerLoginSuccess();
        setDone(true);
        enter();
        return;
      }

      if (mode === "signup") {
        if (!name.trim()) throw new Error("Informe seu nome.");
        const cleanEmail = email.trim().toLowerCase();
        const weak = passwordProblem(password, cleanEmail);
        if (weak) throw new Error(weak.error);
        if (password !== confirmPassword) throw new Error("As senhas informadas não coincidem.");
        // Cadastro já confirmado (o e-mail de confirmação do Supabase não chega); o acesso só libera quando o gestor aprovar.
        const created = await supabase.functions.invoke("signup", { body: { email: cleanEmail, password, fullName: name.trim(), website: "" } });
        const answer = created.data as { ok?: boolean; error?: string; code?: string } | null;
        if (answer?.error) {
          if (answer.code === "EXISTS") { goTo("signin"); toast.info(answer.error); return; }
          throw new Error(answer.error);
        }
        if (created.error && !answer?.ok) throw new Error("Não foi possível criar a conta agora. Tente novamente em instantes.");
        const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) throw error;

        if (data.session) {
          toast.success("Conta criada. Assim que o gestor aprovar, o acesso abre sozinho.");
          enter();
        } else {
          toast.error("O cadastro foi recebido, mas o Supabase ainda não liberou o login sem confirmação. O gestor precisa desativar Confirm Email no projeto.");
          goTo("signin");
        }
        return;
      }

      if (mode === "forgot") {
        const cleanEmail = email.trim().toLowerCase();
        if (!cleanEmail) throw new Error("Informe seu e-mail para recuperar a senha.");

        // Sem e-mail e sem código: o pedido chega ao gestor; quando ele autoriza, esta tela libera a nova senha sozinha.
        if (!forgotSent) {
          const asked = await supabase.functions.invoke("signup", { body: { action: "request_reset", email: cleanEmail, website: "" } });
          const answer = asked.data as { ok?: boolean; error?: string; ticket?: string } | null;
          if (answer?.error) throw new Error(answer.error);
          if ((asked.error && !answer?.ok) || !answer?.ticket) throw new Error("Não foi possível enviar o pedido agora. Tente novamente em instantes.");
          setTicket(answer.ticket);
          saveTicket({ email: cleanEmail, ticket: answer.ticket });
          setStage("waiting");
          setForgotSent(true);
          toast.success("Pedido enviado ao gestor. Assim que ele autorizar, você define a nova senha aqui.");
          return;
        }
        const weak = passwordProblem(password, cleanEmail);
        if (weak) throw new Error(weak.error);
        if (password !== confirmPassword) throw new Error("As senhas informadas não coincidem.");
        const viaCode = useCode && stage !== "authorized";
        if (viaCode && !/^\d{6}$/.test(resetCode)) throw new Error("Digite o código de 6 dígitos que o gestor enviou.");
        const changed = await supabase.functions.invoke("signup", { body: viaCode ? { action: "confirm_reset", email: cleanEmail, code: resetCode, password } : { action: "confirm_reset", email: cleanEmail, ticket, password } });
        const result = changed.data as { ok?: boolean; error?: string } | null;
        if (result?.error) throw new Error(result.error);
        if (changed.error && !result?.ok) throw new Error("Não foi possível trocar a senha agora. Tente novamente em instantes.");
        saveTicket(null);
        // Já entra com a nova senha: sem voltar ao login e sem mais nenhuma confirmação.
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (signInError) { goTo("signin"); toast.success("Senha alterada. Entre com a nova senha."); return; }
        registerLoginSuccess();
        toast.success("Senha alterada. Entrando…");
        enter();
        return;
      }

      if (recoveryStatus !== "ready") {
        throw new Error("O link de recuperação não é válido ou expirou.");
      }

      if (password.length < 8) {
        throw new Error("A nova senha deve ter pelo menos 8 caracteres.");
      }

      if (password !== confirmPassword) {
        throw new Error("As senhas informadas não coincidem.");
      }

      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;

      await supabase.auth.signOut();
      window.history.replaceState({}, "", "/auth");
      setRecoveryStatus("idle");
      setPassword("");
      setConfirmPassword("");
      setMode("signin");
      toast.success("Senha alterada com sucesso. Entre novamente com sua nova senha.");
    } catch (err) {
      const fallback = mode === "forgot"
        ? "Não foi possível enviar o e-mail de recuperação."
        : mode === "reset"
          ? "Não foi possível redefinir sua senha."
          : "Não foi possível autenticar.";
      if ((mode === "signup" || mode === "forgot") && isAuthEmailSendLimit(err)) {
        // Mostrar orientação persistente em vez de um toast cobrindo o formulário.
        setEmailSendBlocked(true);
      } else {
        setFormError(authErrorMessage(err, fallback));
      }
    } finally {
      setLoading(false);
    }
  }

  const title = mode === "signin"
    ? "Bem-vindo de volta"
    : mode === "signup"
      ? "Criar acesso"
      : mode === "forgot"
        ? "Recuperar senha"
        : "Definir nova senha";

  const subtitle = mode === "forgot"
    ? forgotSent
      ? stage === "authorized" ? "O gestor autorizou. Crie a nova senha e você já entra no sistema." : "Pedido enviado. Assim que o gestor autorizar, esta tela libera a nova senha sozinha."
      : "Informe seu e-mail. O gestor recebe o pedido e, ao autorizar, você cria a nova senha na hora, sem e-mail e sem código."
    : mode === "reset"
      ? "Crie uma nova senha para voltar a acessar sua conta ELEVE."
      : mode === "signup"
        ? "Preencha seus dados. Não enviamos e-mail de confirmação: depois de criar a conta, o acesso abre sozinho assim que o gestor aprovar."
        : "Entre com seus dados para acessar a plataforma.";

  return (
    <main className="min-h-dvh bg-[#050b16] lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(480px,0.9fr)] lg:gap-4 lg:bg-background lg:p-4">
      <section className="relative hidden min-h-[calc(100dvh-2rem)] flex-col justify-between overflow-hidden bg-background px-16 py-14 lg:flex xl:px-24" aria-label="ELEVE Gestão Imobiliária">
        <Architecture />
        <img src="/eleve-logo-escuro.png" alt="ELEVE Gestão Imobiliária" className="relative h-auto w-[190px] dark:hidden" /><img src="/eleve-logo.png" alt="" aria-hidden="true" className="relative hidden h-auto w-[190px] dark:block" />
        <div className="relative max-w-[520px]">
          <div className="mb-8 h-px w-12 bg-orange-500" />
          <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-muted-foreground">Gestão ELEVE</p>
          <h2 className="mt-5 text-4xl font-light leading-[1.1] tracking-[-0.045em] text-foreground xl:text-[52px]">Eleve a gestão <span className="font-semibold">do seu negócio</span> imobiliário.</h2>
        </div>
        <p className="relative text-[11px] font-semibold uppercase tracking-[0.28em] text-muted-foreground">Gestão imobiliária</p>
      </section>

      <section className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#050b16] px-6 py-12 text-white lg:min-h-[calc(100dvh-2rem)] lg:rounded-[32px] lg:px-14 lg:ring-1 lg:ring-white/10">
        <div aria-hidden="true" className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[520px] -translate-x-1/2 rounded-full bg-orange-500/[0.12] blur-[110px]" />
        <div className="relative w-full max-w-[352px]">
          <img src="/eleve-login-logo.png" alt="ELEVE Gestão Imobiliária" className="mb-12 h-auto w-[148px]" />
          <div className="mb-8">
            <h1 className="text-[28px] font-medium leading-tight tracking-[-0.03em] text-white">{title}</h1>
            <p className="mt-2 text-[13px] leading-6 text-white/45">{subtitle}</p>
          </div>
          <div>
            {setupIssue ? (
              <div role="alert" className="mb-5 rounded-xl border border-orange-500/30 bg-orange-500/10 px-4 py-3 text-sm text-white">
                <strong className="block">Conexão com o banco não configurada</strong>
                <p className="mt-1 leading-relaxed">{setupIssue}</p>
                <p className="mt-1 text-xs">Solicite ao administrador a configuração do Supabase da ELEVE.</p>
              </div>
            ) : null}
            {emailSendBlocked && (mode === "signup" || mode === "forgot") ? (
              <div role="alert" className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
                <p className="font-bold">Cadastro bloqueado pelo limite de e-mails</p>
                <p className="mt-1 text-xs leading-5">
                  O serviço de autenticação da ELEVE atingiu o limite de envio. Sua conta não foi criada nesta tentativa.
                  O gestor precisa configurar um servidor SMTP próprio no Supabase. Repetir agora não libera o envio.
                </p>
                <p className="mt-2 text-xs leading-5">
                  Já possui cadastro? Use sua senha para entrar. Administrador: consulte a
                  {" "}<a href="https://supabase.com/docs/guides/auth/auth-smtp" className="font-semibold underline" target="_blank" rel="noreferrer">configuração SMTP</a>.
                </p>
                <button type="button" className="mt-3 text-xs font-semibold underline" onClick={() => goTo("signin")}>Voltar ao login</button>
              </div>
            ) : null}
            {mode === "reset" && recoveryStatus === "checking" ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <Loader2 className="size-6 animate-spin text-orange-500" />
                <p className="mt-4 text-sm font-semibold text-white">Validando seu link de recuperação…</p>
                <p className="mt-1 text-xs text-white/45">Isso leva apenas alguns segundos.</p>
              </div>
            ) : mode === "reset" && recoveryStatus === "invalid" ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-4">
                  <p className="text-sm font-bold text-amber-100">Link inválido ou expirado</p>
                  <p className="mt-1 text-xs leading-relaxed text-amber-100/70">
                    Solicite um novo e-mail de recuperação para continuar com segurança.
                  </p>
                </div>
                <Button type="button" className="w-full bg-orange-500 text-[#0a0a0a] hover:bg-orange-400" onClick={() => goTo("forgot")}>Solicitar novo link</Button>
                <button
                  type="button"
                  onClick={() => goTo("signin")}
                  className="w-full text-center text-xs text-white/45 transition-colors hover:text-white"
                >
                  Voltar ao login
                </button>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-5">
                {mode === "signup" ? (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-white/55" htmlFor="name">Nome</Label>
                    <Input className="h-12 rounded-xl border-white/10 bg-white/[0.04] px-4 text-white placeholder:text-white/25 focus-visible:border-orange-500/70 focus-visible:ring-orange-500/20" id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
                  </div>
                ) : null}

                {mode !== "reset" ? (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-white/55" htmlFor="email">E-mail</Label>
                    <Input
                      className="h-12 rounded-xl border-white/10 bg-white/[0.04] px-4 text-white placeholder:text-white/25 focus-visible:border-orange-500/70 focus-visible:ring-orange-500/20"
                      id="email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      readOnly={mode === "forgot" && forgotSent}
                    />
                  </div>
                ) : null}

                {mode === "signin" || mode === "signup" ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <Label className="text-xs font-medium text-white/55" htmlFor="password">Senha</Label>
                      {mode === "signin" ? (
                        <button
                          type="button"
                          onClick={() => goTo("forgot")}
                          className="text-xs font-medium text-white/45 transition-colors hover:text-orange-400"
                        >
                          Esqueci minha senha
                        </button>
                      ) : null}
                    </div>
                    <PasswordInput
                      className="h-12 rounded-xl border-white/10 bg-white/[0.04] px-4 text-white placeholder:text-white/25 focus-visible:border-orange-500/70 focus-visible:ring-orange-500/20"
                      id="password"
                     
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    />
                  </div>
                ) : null}

                {mode === "signup" ? (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-white/55" htmlFor="signup-confirm">Confirmar senha</Label>
                    <PasswordInput
                      className="h-12 rounded-xl border-white/10 bg-white/[0.04] px-4 text-white placeholder:text-white/25 focus-visible:border-orange-500/70 focus-visible:ring-orange-500/20"
                      id="signup-confirm"
                     
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                    <p className="text-[10px] text-white/60">Mínimo de 8 caracteres, com letras e números.</p>
                  </div>
                ) : null}

                {mode === "reset" ? (
                  <>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-white/55" htmlFor="new-password">Nova senha</Label>
                      <PasswordInput
                        className="h-12 rounded-xl border-white/10 bg-white/[0.04] px-4 text-white placeholder:text-white/25 focus-visible:border-orange-500/70 focus-visible:ring-orange-500/20"
                      id="new-password"
                       
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                      <p className="text-[10px] text-white/60">Use pelo menos 8 caracteres.</p>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-white/55" htmlFor="confirm-password">Confirmar nova senha</Label>
                      <PasswordInput
                        className="h-12 rounded-xl border-white/10 bg-white/[0.04] px-4 text-white placeholder:text-white/25 focus-visible:border-orange-500/70 focus-visible:ring-orange-500/20"
                      id="confirm-password"
                       
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                    </div>
                  </>
                ) : null}

                {mode === "forgot" && forgotSent && stage === "waiting" && !useCode ? (
                  <div className="space-y-3">
                    <div role="status" aria-live="polite" className="flex items-start gap-3 rounded-2xl border border-orange-500/30 bg-orange-500/10 px-4 py-4">
                      <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-orange-500" />
                      <div>
                        <p className="text-sm font-bold text-white">Aguardando o gestor autorizar</p>
                        <p className="mt-1 text-xs leading-relaxed text-white/60">O pedido de <strong>{email.trim()}</strong> já está na Central do gestor. Deixe esta tela aberta: ela libera a nova senha assim que ele autorizar.</p>
                      </div>
                    </div>
                    <button type="button" className="w-full text-center text-xs text-white/45 underline hover:text-white" onClick={() => setUseCode(true)}>O gestor me passou um código</button>
                  </div>
                ) : null}

                {mode === "forgot" && forgotSent && stage === "expired" ? (
                  <div role="alert" className="space-y-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-4">
                    <p className="text-sm font-bold text-amber-100">O pedido expirou</p>
                    <p className="text-xs text-amber-100/70">Faça um novo pedido para o gestor autorizar.</p>
                    <Button type="button" className="w-full bg-orange-500 text-[#0a0a0a] hover:bg-orange-400" onClick={() => { const keep = email; goTo("forgot"); setEmail(keep); }}>Fazer novo pedido</Button>
                  </div>
                ) : null}

                {mode === "forgot" && forgotSent && (stage === "authorized" || useCode) ? (
                  <>
                    {stage === "authorized" ? (
                      <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-4">
                        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
                        <div><p className="text-sm font-bold text-emerald-100">Autorizado pelo gestor</p><p className="mt-1 text-xs text-emerald-100/70">Escolha a nova senha para <strong>{email.trim()}</strong>.</p></div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Label className="text-xs font-medium text-white/55" htmlFor="reset-code">Código do gestor</Label>
                        <Input className="h-12 rounded-lg border-zinc-200 bg-zinc-50/60 px-4 text-center font-mono text-xl tracking-[0.4em] focus-visible:border-orange-500 focus-visible:ring-orange-500/20" id="reset-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" required value={resetCode} onChange={(e) => setResetCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
                        <button type="button" className="text-xs text-white/45 underline hover:text-white" onClick={() => setUseCode(false)}>Voltar a aguardar a autorização</button>
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-white/55" htmlFor="forgot-password">Nova senha</Label>
                      <PasswordInput className="h-12 rounded-xl border-white/10 bg-white/[0.04] px-4 text-white placeholder:text-white/25 focus-visible:border-orange-500/70 focus-visible:ring-orange-500/20" id="forgot-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-white/55" htmlFor="forgot-confirm">Confirmar nova senha</Label>
                      <PasswordInput className="h-12 rounded-xl border-white/10 bg-white/[0.04] px-4 text-white placeholder:text-white/25 focus-visible:border-orange-500/70 focus-visible:ring-orange-500/20" id="forgot-confirm" required minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" />
                      <p className="text-[10px] text-white/60">Mínimo de 8 caracteres, com letras e números.</p>
                    </div>
                  </>
                ) : null}

                {formError ? (
                  <p id="auth-error" role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-[13px] leading-5 text-red-200">{formError}</p>
                ) : null}

                <Button type="submit" className={`group h-12 w-full rounded-xl bg-orange-500 text-sm font-semibold text-[#0a0a0a] shadow-none transition-[background-color,transform] duration-200 hover:bg-orange-400 active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100 ${mode === "forgot" && forgotSent && ((stage === "waiting" && !useCode) || stage === "expired") ? "hidden" : ""}`} disabled={loading || done || Boolean(setupIssue) || (mode === "reset" && recoveryStatus !== "ready")}>
                  {loading ? <Loader2 className="size-4 animate-spin" /> : null}
                  {mode === "signin"
                    ? done ? "Entrando…" : "Entrar"
                    : mode === "signup"
                      ? "Criar conta"
                      : mode === "forgot"
                        ? forgotSent ? "Salvar nova senha e entrar" : "Pedir autorização ao gestor"
                        : "Salvar nova senha"}
                  {done ? <CheckCircle2 className="ml-1 size-4" aria-hidden="true" /> : !loading ? <ArrowRight className="ml-1 size-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" /> : null}
                </Button>
              </form>
            )}

            {mode !== "reset" || recoveryStatus === "ready" ? (
              <div className="mt-5 space-y-2 text-center">
                {mode === "signin" ? (
                  <button
                    type="button"
                    onClick={() => goTo("signup")}
                    className="w-full text-center text-xs text-white/45 transition-colors hover:text-white"
                  >
                    Não tenho acesso ainda — criar conta
                  </button>
                ) : null}

                {mode === "signup" || mode === "forgot" ? (
                  <button
                    type="button"
                    onClick={() => goTo("signin")}
                    className="w-full text-center text-xs text-white/45 transition-colors hover:text-white"
                  >
                    Voltar ao login
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <footer className="mt-12 text-[11px] leading-5 text-white/60">
            <p>Acesso exclusivo para a equipe ELEVE.</p>
            <nav aria-label="Documentos legais públicos" className="mt-2 flex items-center gap-x-3">
              <Link to="/politica-de-privacidade" className="transition-colors duration-200 hover:text-orange-400 focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500">
                Privacidade
              </Link>
              <span aria-hidden="true" className="text-white/20">·</span>
              <Link to="/termos-de-servico" className="transition-colors duration-200 hover:text-orange-400 focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500">
                Termos
              </Link>
            </nav>
          </footer>
        </div>
      </section>
    </main>
  );
}
