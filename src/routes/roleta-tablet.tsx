import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, KeyRound, Loader2, LogIn, Radio, Sparkles } from "lucide-react";
import { toast } from "sonner";
import logoAsset from "@/assets/eleve-logo.png.asset.json";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { useCurrentAccess } from "@/lib/management";

export const Route = createFileRoute("/roleta-tablet")({
  head: () => ({
    meta: [
      { title: "Roleta Live Tablet | ELEVE Gestão Imobiliária" },
      {
        name: "description",
        content: "Painel de autoatendimento para tablet: cada corretor atualiza o próprio status da roleta.",
      },
    ],
  }),
  component: ProtectedRoletaTabletPage,
});

const db = supabase as any;

type KioskStatus = "present" | "back_soon" | "visit" | "service" | "absent";

type KioskRow = {
  entry_id: string;
  attendance_date: string;
  broker_name: string;
  photo_url: string | null;
  draw_order: number | null;
  status: KioskStatus;
  updated_at: string;
};

const STATUS_OPTIONS: { value: KioskStatus; label: string }[] = [
  { value: "present", label: "PRESENTE" },
  { value: "absent", label: "AUSENTE" },
  { value: "back_soon", label: "VOLTA JÁ" },
  { value: "visit", label: "EM VISITA" },
  { value: "service", label: "ATENDIMENTO" },
];

const STATUS: Record<KioskStatus, { label: string; dot: string; ring: string; select: string }> = {
  present: {
    label: "PRESENTE",
    dot: "bg-emerald-500",
    ring: "ring-emerald-200",
    select: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  back_soon: {
    label: "VOLTA JÁ",
    dot: "bg-violet-500",
    ring: "ring-violet-200",
    select: "border-violet-200 bg-violet-50 text-violet-700",
  },
  visit: {
    label: "EM VISITA",
    dot: "bg-orange-500",
    ring: "ring-orange-200",
    select: "border-orange-200 bg-orange-50 text-orange-700",
  },
  service: {
    label: "ATENDIMENTO",
    dot: "bg-amber-500",
    ring: "ring-amber-200",
    select: "border-amber-200 bg-amber-50 text-amber-700",
  },
  absent: {
    label: "AUSENTE",
    dot: "bg-rose-500",
    ring: "ring-rose-200",
    select: "border-rose-200 bg-rose-50 text-rose-700",
  },
};

function saoPauloDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

function useSaoPauloDateKey() {
  const [dateKey, setDateKey] = useState(() => saoPauloDateKey());

  useEffect(() => {
    const sync = () => {
      const next = saoPauloDateKey();
      setDateKey((current) => (current === next ? current : next));
    };
    const interval = window.setInterval(sync, 30_000);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return dateKey;
}

function formatLongDate(dateKey: string) {
  const date = new Date(`${dateKey}T12:00:00-03:00`);
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "long",
  }).format(date);
}

function useKioskRows(dateKey: string) {
  return useQuery({
    queryKey: ["roleta-tablet", dateKey],
    staleTime: 0,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<KioskRow[]> => {
      const { data, error } = await db
        .from("attendance_live_snapshot")
        .select("entry_id, attendance_date, broker_name, photo_url, draw_order, status, updated_at")
        .eq("attendance_date", dateKey)
        .order("draw_order", { ascending: true, nullsFirst: false });

      if (error) throw error;
      return (data ?? []) as KioskRow[];
    },
  });
}

function useKioskStatusMutation(dateKey: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ entryId, status }: { entryId: string; status: KioskStatus }) => {
      const { error } = await db.rpc("update_attendance_status_kiosk", { _entry_id: entryId, _status: status });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["roleta-tablet", dateKey] });
      void queryClient.invalidateQueries({ queryKey: ["roleta-live", dateKey] });
    },
  });
}

function computeGrid(count: number) {
  if (count <= 0) return { cols: 1, rows: 1 };
  const targetAspect = 15 / 9;
  let cols = Math.max(1, Math.ceil(Math.sqrt(count * targetAspect)));
  let rows = Math.ceil(count / cols);
  while (cols > 1 && (cols - 1) * rows >= count) cols -= 1;
  rows = Math.ceil(count / cols);
  return { cols, rows };
}

function tabletBrokerName(fullName: string) {
  return fullName.trim().split(/\s+/).slice(0, 2).join(" ");
}

type CheckinRow = {
  broker_id: string;
  broker_name: string;
  photo_url: string | null;
  checkin_date: string | null;
};

function useCheckinRoster(dateKey: string) {
  return useQuery({
    queryKey: ["roleta-tablet-checkin", dateKey],
    staleTime: 0,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<CheckinRow[]> => {
      const { data, error } = await db
        .from("attendance_checkin_snapshot")
        .select("broker_id, broker_name, photo_url, checkin_date")
        .order("broker_name", { ascending: true });

      if (error) throw error;
      return (data ?? []) as CheckinRow[];
    },
  });
}

function useCheckinMutation(dateKey: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ brokerId, password }: { brokerId: string; password: string }) => {
      const { data, error } = await db.rpc("checkin_attendance_kiosk", { _broker_id: brokerId, _password: password });
      if (error) throw error;
      return Boolean(data);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["roleta-tablet-checkin", dateKey] });
    },
  });
}

function ProtectedRoletaTabletPage() {
  const access = useCurrentAccess();
  if (access.isPending) return <div className="grid min-h-screen place-items-center text-sm text-zinc-600">Verificando acesso…</div>;
  if (!access.data?.userId) return <Navigate to="/auth" replace />;
  if (!access.data.approved) return <div role="alert" className="grid min-h-screen place-items-center text-center text-sm text-zinc-700">Seu cadastro ainda não foi aprovado.</div>;
  return <RoletaTabletPage />;
}
function RoletaTabletPage() {
  const dateKey = useSaoPauloDateKey();
  const kiosk = useKioskRows(dateKey);
  // A roleta de tablet é pública para consulta/check-in. Alterar status
  // exige sessão de gestor aprovada, validada pelo servidor e RLS.
  const adminSession = useQuery({
    queryKey: ["roleta-tablet-admin-session"],
    queryFn: async () => {
      const { data: verified, error } = await supabase.auth.getUser();
      if (error || !verified.user) return false;
      const { data: isAdmin, error: roleError } = await db.rpc("is_admin", { _user_id: verified.user.id });
      return !roleError && isAdmin === true;
    },
    retry: false,
    staleTime: 30_000,
  });
  const updateStatus = useKioskStatusMutation(dateKey);
  const checkinRoster = useCheckinRoster(dateKey);
  const checkin = useCheckinMutation(dateKey);
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [pendingEntryId, setPendingEntryId] = useState<string | null>(null);
  const [loginBroker, setLoginBroker] = useState<CheckinRow | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    const channel = supabase
      .channel(`roleta-tablet-${dateKey}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "attendance_live_snapshot",
          filter: `attendance_date=eq.${dateKey}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["roleta-tablet", dateKey] });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "attendance_checkin_snapshot" },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["roleta-tablet-checkin", dateKey] });
        },
      )
      .subscribe((status) => {
        setConnected(status === "SUBSCRIBED");
      });

    return () => {
      setConnected(false);
      void supabase.removeChannel(channel);
    };
  }, [dateKey, queryClient]);

  const rows = useMemo(() => {
    const all = kiosk.data ?? [];
    const active = all
      .filter((row) => row.status !== "absent")
      .sort((a, b) => (a.draw_order ?? Number.MAX_SAFE_INTEGER) - (b.draw_order ?? Number.MAX_SAFE_INTEGER));
    const absent = all
      .filter((row) => row.status === "absent")
      .sort((a, b) => a.broker_name.localeCompare(b.broker_name, "pt-BR"));
    return [...active, ...absent];
  }, [kiosk.data]);
  const nextEntry = useMemo(() => rows.find((row) => row.status === "present") ?? null, [rows]);
  const nextEntryId = nextEntry?.entry_id ?? null;
  const { cols, rows: gridRows } = useMemo(() => computeGrid(rows.length), [rows.length]);

  async function handleStatusChange(row: KioskRow, status: KioskStatus) {
    if (status === row.status || pendingEntryId) return;
    setPendingEntryId(row.entry_id);
    try {
      await updateStatus.mutateAsync({ entryId: row.entry_id, status });
      toast.success(`${row.broker_name}: ${STATUS[status].label}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o status.");
    } finally {
      setPendingEntryId(null);
    }
  }

  const checkinRows = useMemo(
    () => [...(checkinRoster.data ?? [])].sort((a, b) => a.broker_name.localeCompare(b.broker_name, "pt-BR")),
    [checkinRoster.data],
  );
  const { cols: checkinCols, rows: checkinGridRows } = useMemo(() => computeGrid(checkinRows.length), [checkinRows.length]);

  function openLogin(row: CheckinRow) {
    if (row.checkin_date === dateKey) return;
    setLoginBroker(row);
    setPassword("");
    setLoginError(null);
  }

  function closeLogin() {
    setLoginBroker(null);
    setPassword("");
    setLoginError(null);
  }

  async function handleLoginSubmit() {
    if (!loginBroker || !password || checkin.isPending) return;
    setLoginError(null);
    try {
      const ok = await checkin.mutateAsync({ brokerId: loginBroker.broker_id, password });
      if (!ok) {
        setLoginError("Senha incorreta. Tente novamente.");
        return;
      }
      toast.success(`${loginBroker.broker_name} está disponível para a roleta de hoje.`);
      closeLogin();
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Não foi possível confirmar a senha.");
    }
  }

  return (
    <main className="flex h-dvh w-full flex-col overflow-hidden bg-[#e9ecf0] text-foreground">
      <header className="flex shrink-0 items-center justify-between gap-3 bg-zinc-950 px-5 py-3 text-white sm:px-8">
        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-xl bg-card px-3 py-1.5 shadow-sm">
            <img src={logoAsset.url} alt="ELEVE" className="h-6 w-auto object-contain sm:h-7" />
          </div>
          <div className="hidden sm:block">
            <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-orange-100">
              <Radio className="size-3" /> Roleta Live Tablet
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] capitalize text-white/55">
              <CalendarDays className="size-3" /> {formatLongDate(dateKey)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {nextEntry ? (
            <span className="hidden items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-400/10 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.1em] text-amber-200 sm:inline-flex">
              Próximo: {nextEntry.broker_name}
            </span>
          ) : null}
          <div className="flex items-center gap-2">
            <span className="relative flex size-2.5 items-center justify-center">
              <span className={cn("absolute size-2 rounded-full", connected ? "bg-emerald-400 animate-ping" : "bg-amber-300")} />
              <span className={cn("relative size-2 rounded-full", connected ? "bg-emerald-400" : "bg-amber-300")} />
            </span>
            <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/60">
              {connected ? "Ao vivo" : "Sincronizando"}
            </span>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 p-3 sm:p-4">
        {kiosk.isLoading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="size-7 animate-spin text-orange-500" />
          </div>
        ) : kiosk.isError ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <h2 className="text-xl font-black">O painel do tablet ainda não está disponível</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
              Peça para o gestor instalar a Roleta Live Tablet no banco de dados. Assim que a instalação for concluída, este mesmo link funcionará normalmente.
            </p>
          </div>
        ) : rows.length ? (
          <div
            className="grid h-full w-full gap-3"
            style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${gridRows}, 1fr)` }}
          >
            {rows.map((row, index) => {
              const isPending = pendingEntryId === row.entry_id;
              const isNext = row.entry_id === nextEntryId;
              const displayName = tabletBrokerName(row.broker_name);
              return (
                <div
                  key={row.entry_id}
                  className={cn(
                    "relative flex min-h-0 min-w-0 flex-col items-center justify-between gap-2 rounded-2xl border bg-card p-3 shadow-[0_16px_45px_-32px_rgba(4,29,61,.6)] ring-1 transition-opacity",
                    isNext ? "ring-2 ring-amber-400 bg-amber-50/40" : STATUS[row.status].ring,
                    isPending && "opacity-60",
                  )}
                >
                  <span
                    className={cn(
                      "absolute left-2 top-2 inline-flex size-[clamp(1.3rem,3.2vh,1.9rem)] items-center justify-center rounded-lg text-[clamp(0.55rem,1.1vh,0.72rem)] font-black text-white",
                      isNext ? "bg-amber-500" : row.status === "absent" ? "bg-rose-400" : "bg-black",
                    )}
                  >
                    {row.status === "absent" ? "—" : `${row.draw_order ?? index + 1}º`}
                  </span>
                  {isNext ? (
                    <span className="absolute right-2 top-2 rounded-full bg-amber-500 px-2 py-0.5 text-[clamp(0.5rem,1vh,0.62rem)] font-black uppercase tracking-[0.06em] text-white">
                      Próximo
                    </span>
                  ) : null}

                  <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2">
                    <BrokerAvatar
                      name={row.broker_name}
                      photoUrl={row.photo_url}
                      className="size-[clamp(2.5rem,9vh,5rem)] shrink-0 ring-4 ring-[#fff7ed]"
                    />
                    <p title={row.broker_name} className="w-full truncate text-center text-[clamp(0.7rem,1.9vh,1.1rem)] font-black tracking-[-0.01em] text-foreground">
                      {displayName}
                    </p>
                    <span className="inline-flex items-center gap-1.5 text-[clamp(0.55rem,1.1vh,0.72rem)] font-black uppercase tracking-[0.08em] text-muted-foreground">
                      <span className={cn("size-1.5 rounded-full", STATUS[row.status].dot)} /> {STATUS[row.status].label}
                    </span>
                  </div>
                  {adminSession.data === true ? (
                    <select
                      aria-label={`Status de ${row.broker_name}`}
                      value={row.status}
                      disabled={isPending}
                      onChange={(event) => void handleStatusChange(row, event.target.value as KioskStatus)}
                      className={cn(
                        "h-[clamp(2.25rem,5vh,3rem)] w-full shrink-0 rounded-xl border px-2 text-center text-[clamp(0.65rem,1.3vh,0.85rem)] font-bold outline-none",
                        STATUS[row.status].select,
                      )}
                    >
                      {STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div aria-label={`Status de ${row.broker_name}: ${STATUS[row.status].label}`}
                      title="Somente gestores autenticados podem alterar o status"
                      className={cn(
                        "flex h-[clamp(2.25rem,5vh,3rem)] w-full shrink-0 items-center justify-center rounded-xl border px-2 text-[clamp(0.65rem,1.3vh,0.85rem)] font-bold",
                        STATUS[row.status].select,
                      )}>
                      {STATUS[row.status].label}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full flex-col overflow-hidden">
            <div className="mb-3 shrink-0 text-center">
              <Sparkles className="mx-auto size-6 text-orange-500" />
              <h2 className="mt-2 text-lg font-black sm:text-xl">A roleta de hoje ainda não foi gerada</h2>
              <p className="mx-auto mt-1 max-w-xl text-xs text-muted-foreground sm:text-sm">
                Toque no seu nome e digite sua senha do sistema para participar. Sorteio automático às 09:30 caso o gestor não gere manualmente antes.
              </p>
            </div>

            {checkinRoster.isLoading ? (
              <div className="flex flex-1 items-center justify-center">
                <Loader2 className="size-7 animate-spin text-orange-500" />
              </div>
            ) : checkinRoster.isError ? (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <p className="text-sm font-semibold">O check-in do tablet ainda não está disponível</p>
                <p className="mx-auto mt-2 max-w-xl text-xs text-muted-foreground">
                  Peça para o gestor instalar a atualização de check-in da Roleta Live Tablet no banco de dados.
                </p>
              </div>
            ) : checkinRows.length ? (
              <div
                className="grid min-h-0 flex-1 gap-3"
                style={{ gridTemplateColumns: `repeat(${checkinCols}, 1fr)`, gridTemplateRows: `repeat(${checkinGridRows}, 1fr)` }}
              >
                {checkinRows.map((row) => {
                  const isCheckedIn = row.checkin_date === dateKey;
                  const displayName = tabletBrokerName(row.broker_name);
                  return (
                    <button
                      key={row.broker_id}
                      type="button"
                      onClick={() => openLogin(row)}
                      disabled={isCheckedIn}
                      className={cn(
                        "relative flex min-h-0 min-w-0 flex-col items-center justify-center gap-2 rounded-2xl border bg-card p-3 shadow-[0_16px_45px_-32px_rgba(4,29,61,.6)] ring-1 transition-all",
                        isCheckedIn ? "ring-emerald-300 bg-emerald-50/50" : "ring-[#fed7aa] hover:ring-orange-300 hover:shadow-[0_20px_50px_-30px_rgba(234,88,12,.25)] active:scale-[0.98]",
                      )}
                    >
                      {isCheckedIn ? (
                        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[clamp(0.5rem,1vh,0.62rem)] font-black uppercase tracking-[0.06em] text-white">
                          <CheckCircle2 className="size-3" /> Disponível
                        </span>
                      ) : (
                        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-2 py-0.5 text-[clamp(0.5rem,1vh,0.62rem)] font-black uppercase tracking-[0.06em] text-foreground/60">
                          <LogIn className="size-3" /> Toque para entrar
                        </span>
                      )}
                      <BrokerAvatar
                        name={row.broker_name}
                        photoUrl={row.photo_url}
                        className="size-[clamp(2.5rem,9vh,5rem)] shrink-0 ring-4 ring-[#fff7ed]"
                      />
                      <p title={row.broker_name} className="w-full truncate text-center text-[clamp(0.7rem,1.9vh,1.1rem)] font-black tracking-[-0.01em] text-foreground">
                        {displayName}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center text-center text-sm text-muted-foreground">
                Nenhum corretor ativo cadastrado.
              </div>
            )}
          </div>
        )}
      </div>

      <Dialog open={Boolean(loginBroker)} onOpenChange={(open) => !open && closeLogin()}>
        <DialogContent className="rounded-[1.5rem] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <KeyRound className="size-4 text-orange-500" /> {loginBroker?.broker_name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="tablet-checkin-password">Digite sua senha do sistema</Label>
            <Input
              id="tablet-checkin-password"
              type="password"
              autoFocus
              value={password}
              onChange={(event) => { setPassword(event.target.value); setLoginError(null); }}
              onKeyDown={(event) => { if (event.key === "Enter") void handleLoginSubmit(); }}
              placeholder="••••••••"
            />
            {loginError ? <p className="text-xs font-semibold text-rose-600">{loginError}</p> : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeLogin} className="rounded-xl">Cancelar</Button>
            <Button type="button" onClick={() => void handleLoginSubmit()} disabled={!password || checkin.isPending} className="rounded-xl">
              {checkin.isPending ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
              Entrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
