import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarCheck2,
  Check,
  Clock3,
  Download,
  Loader2,
  RefreshCw,
  Shuffle,
  Sparkles,
  Undo2,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import logoAsset from "@/assets/eleve-logo.png.asset.json";
import { AttendanceMonthlyHistory } from "@/components/AttendanceMonthlyHistory";
import { MyStatusRequestControl } from "@/components/AttendanceApprovalCenter";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatCard } from "@/components/StatCard";
import { supabase } from "@/integrations/supabase/client";
import { urlToDataUrl } from "@/lib/image";
import {
  type AttendanceEntry,
  type AttendanceHistory,
  type AttendanceStatus,
  useCurrentAccess,
} from "@/lib/management";
import { useBrokers } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/roleta")({
  head: () => ({ meta: [{ title: "Roleta de atendimento | ELEVE" }] }),
  component: AttendanceWheelPage,
});

const db = supabase as any;

type WheelStatus = AttendanceStatus | "back_soon";
type WheelEntry = Omit<AttendanceEntry, "status"> & { status: WheelStatus; broker_name?: string; photo_url?: string | null };
type AttendanceHistoryEvent = Omit<AttendanceHistory, "status"> & {
  status: WheelStatus;
  event_kind?: "initial" | "change";
};

type AttendanceSnapshot = {
  day: {
    id: string;
    attendance_date: string;
    drawn_at: string | null;
    closed_at?: string | null;
  } | null;
  entries: WheelEntry[];
  history: AttendanceHistoryEvent[];
};

const EMPTY_ATTENDANCE_SNAPSHOT: AttendanceSnapshot = {
  day: null,
  entries: [],
  history: [],
};

const STATUS: Record<WheelStatus, { label: string; className: string; fg: string; bg: string }> = {
  present: { label: "PRESENTE", className: "bg-emerald-500/12 text-emerald-700", fg: "#047857", bg: "#ECFDF5" },
  back_soon: { label: "VOLTA JÁ", className: "bg-violet-500/12 text-violet-700", fg: "#6D28D9", bg: "#F5F3FF" },
  visit: { label: "EM VISITA", className: "bg-orange-500/12 text-orange-700", fg: "#1D4ED8", bg: "#EFF6FF" },
  service: { label: "ATENDIMENTO", className: "bg-amber-500/12 text-amber-700", fg: "#B45309", bg: "#FFFBEB" },
  absent: { label: "AUSENTE", className: "bg-rose-500/12 text-rose-700", fg: "#BE123C", bg: "#FFF1F2" },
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

function eventBelongsToSession(event: AttendanceHistoryEvent, sessionDateKey: string) {
  const changedAt = new Date(event.changed_at);
  if (Number.isNaN(changedAt.getTime())) return false;
  return saoPauloDateKey(changedAt) === sessionDateKey;
}

function useSaoPauloSessionDateKey() {
  const [dateKey, setDateKey] = useState(() => saoPauloDateKey());

  useEffect(() => {
    const syncDate = () => {
      const next = saoPauloDateKey();
      setDateKey((current) => current === next ? current : next);
    };

    syncDate();
    const interval = window.setInterval(syncDate, 1_000);
    window.addEventListener("focus", syncDate);
    document.addEventListener("visibilitychange", syncDate);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", syncDate);
      document.removeEventListener("visibilitychange", syncDate);
    };
  }, []);

  return dateKey;
}

function useCurrentAttendanceSession(enabled: boolean, sessionDateKey: string) {
  return useQuery({
    queryKey: ["attendance", "current-session", sessionDateKey],
    enabled,
    staleTime: 0,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<AttendanceSnapshot> => {
      const snapshot = await db.rpc("get_today_attendance_snapshot");
      if (!snapshot.error && snapshot.data) {
        const raw = snapshot.data as any;

        if (raw.day?.attendance_date && raw.day.attendance_date !== sessionDateKey) {
          return EMPTY_ATTENDANCE_SNAPSHOT;
        }

        const rawHistory = Array.isArray(raw.history) ? raw.history as AttendanceHistoryEvent[] : [];
        return {
          day: raw.day ?? null,
          entries: Array.isArray(raw.entries) ? raw.entries as WheelEntry[] : [],
          history: rawHistory.filter((item) => eventBelongsToSession(item, sessionDateKey)),
        };
      }

      const { data: day, error: dayError } = await db
        .from("attendance_days")
        .select("*")
        .eq("attendance_date", sessionDateKey)
        .maybeSingle();
      if (dayError) throw snapshot.error ?? dayError;
      if (!day || day.attendance_date !== sessionDateKey) return EMPTY_ATTENDANCE_SNAPSHOT;

      const { data: entries, error: entriesError } = await db
        .from("attendance_entries")
        .select("*")
        .eq("day_id", day.id)
        .order("draw_order", { ascending: true, nullsFirst: false });
      if (entriesError) throw entriesError;

      const ids = (entries ?? []).map((entry: any) => entry.id);
      let history: AttendanceHistoryEvent[] = [];
      if (ids.length) {
        const { data: historyRows, error: historyError } = await db
          .from("attendance_status_history")
          .select("*")
          .in("entry_id", ids)
          .order("changed_at", { ascending: false });
        if (historyError) throw historyError;
        history = (historyRows ?? []).filter((item: AttendanceHistoryEvent) => eventBelongsToSession(item, sessionDateKey));
      }

      return { day, entries: (entries ?? []) as WheelEntry[], history };
    },
  });
}

function useAttendanceStatusMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ entryId, status }: { entryId: string; status: WheelStatus }) => {
      const rpc = await db.rpc("update_attendance_status", { _entry_id: entryId, _status: status });
      if (!rpc.error) return;

      const { error } = await db
        .from("attendance_entries")
        .update({ status, updated_at: new Date().toISOString(), ...(status === "absent" ? { draw_order: null } : {}) })
        .eq("id", entryId);
      if (error) throw rpc.error ?? error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["attendance"] });
      void qc.invalidateQueries({ queryKey: ["attendance-monthly-report"] });
      void qc.invalidateQueries({ queryKey: ["roleta-live"] });
    },
  });
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "DR";
}

function ordinal(position: number | null) {
  return position ? `${position}º` : "—";
}

function localDateKey(date = new Date()) {
  return saoPauloDateKey(date);
}

function actualStatusChanges(history: AttendanceHistoryEvent[], entryId: string, sessionDateKey: string) {
  const rows = history
    .filter((item) => item.entry_id === entryId && eventBelongsToSession(item, sessionDateKey))
    .sort((a, b) => new Date(b.changed_at).getTime() - new Date(a.changed_at).getTime());

  const hasKinds = rows.some((item) => item.event_kind === "initial" || item.event_kind === "change");
  if (hasKinds) return rows.filter((item) => item.event_kind !== "initial").slice(0, 4);

  const legacy = [...rows];
  const oldest = legacy[legacy.length - 1];
  if (oldest?.status === "present") legacy.pop();
  return legacy.slice(0, 4);
}

function StatusChangeDots({ history }: { history: AttendanceHistoryEvent[] }) {
  if (!history.length) return null;
  return (
    <div className="hidden items-center gap-1.5 xl:flex" aria-label="Mudanças de status desta roleta">
      {history.slice(0, 3).map((item) => (
        <span
          key={item.id}
          title={`${STATUS[item.status].label} · ${new Date(item.changed_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}`}
          className={cn(
            "size-2 rounded-full ring-2 ring-white",
            item.status === "present" && "bg-emerald-500",
            item.status === "back_soon" && "bg-violet-500",
            item.status === "visit" && "bg-orange-500",
            item.status === "service" && "bg-amber-500",
            item.status === "absent" && "bg-rose-500",
          )}
        />
      ))}
    </div>
  );
}

function AttendanceWheelPage() {
  const access = useCurrentAccess();
  const brokers = useBrokers();
  const sessionDateKey = useSaoPauloSessionDateKey();
  const isManager = access.data?.isManager === true;
  const canViewToday = Boolean(access.data?.approved && (
    isManager || access.data.pagePermissions.some((permission) => permission.page_key === "attendance")
  ));
  const attendance = useCurrentAttendanceSession(canViewToday, sessionDateKey);
  const updateStatus = useAttendanceStatusMutation();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [undoOpen, setUndoOpen] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [restoringEntryId, setRestoringEntryId] = useState<string | null>(null);
  const initializedDay = useRef<string | null>(null);

  const brokerMap = useMemo(
    () => Object.fromEntries([
      ...(brokers.data ?? []).map((broker) => [broker.id, broker] as const),
      ...(attendance.data?.entries ?? []).map((entry) => [entry.broker_id, {
        id: entry.broker_id,
        name: entry.broker_name ?? "Corretor",
        photo_url: entry.photo_url ?? null,
      }] as const),
    ]),
    [brokers.data, attendance.data?.entries],
  );

  useEffect(() => {
    initializedDay.current = null;
    setSelected([]);
    setRestoringEntryId(null);
  }, [sessionDateKey]);

  const sessionIsToday = attendance.data?.day?.attendance_date === sessionDateKey;
  const dayId = sessionIsToday ? attendance.data?.day?.id ?? null : null;

  useEffect(() => {
    if (!dayId) {
      if (!attendance.isLoading) {
        initializedDay.current = null;
        setSelected([]);
      }
      return;
    }
    if (initializedDay.current === dayId) return;
    initializedDay.current = dayId;
    setSelected(
      (attendance.data?.entries ?? [])
        .filter((entry) => entry.status !== "absent")
        .map((entry) => entry.broker_id),
    );
  }, [dayId, attendance.data?.entries, attendance.isLoading]);

  if (access.isLoading) {
    return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;
  }

  if (!canViewToday) {
    return (
      <div className="surface mx-auto max-w-xl px-6 py-16 text-center">
        <h1 className="mt-4 text-xl font-semibold">Acesso à roleta não liberado</h1>
        <p className="mt-2 text-sm text-muted-foreground">Solicite ao gestor permissão para visualizar a roleta de hoje.</p>
      </div>
    );
  }

  const entries = sessionIsToday ? attendance.data?.entries ?? [] : [];
  const history = sessionIsToday
    ? (attendance.data?.history ?? []).filter((item) => eventBelongsToSession(item, sessionDateKey))
    : [];
  const activeEntries = [...entries]
    .filter((entry) => entry.status !== "absent")
    .sort((a, b) => (a.draw_order ?? Number.MAX_SAFE_INTEGER) - (b.draw_order ?? Number.MAX_SAFE_INTEGER));
  const availableEntries = activeEntries.filter((entry) => entry.status === "present");
  const backSoonEntries = activeEntries.filter((entry) => entry.status === "back_soon");
  const nextAvailableEntryId = availableEntries[0]?.id ?? null;
  const absentEntries = [...entries]
    .filter((entry) => entry.status === "absent")
    .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  const drawnAt = sessionIsToday ? attendance.data?.day?.drawn_at as string | null | undefined : null;
  const todayLabel = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date());

  async function refreshAttendanceData() {
    await Promise.all([
      attendance.refetch(),
      queryClient.invalidateQueries({ queryKey: ["attendance-monthly-report"] }),
      queryClient.invalidateQueries({ queryKey: ["roleta-live"] }),
    ]);
  }

  async function handleGenerate() {
    if (!isManager || !selected.length || generating) return;
    setGenerating(true);
    try {
      const { error } = await db.rpc("generate_attendance_order", { _broker_ids: selected });
      if (error) throw error;
      await refreshAttendanceData();
      toast.success("Roleta gerada com uma nova ordem aleatória.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar a roleta.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleUndoDraw() {
    if (!isManager || undoing) return;
    setUndoing(true);
    try {
      const { error } = await db.rpc("undo_attendance_draw");
      if (error) throw error;
      await refreshAttendanceData();
      toast.success("Sorteio desfeito. Ajuste a equipe e gere a roleta de novo quando quiser.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível desfazer o sorteio.");
    } finally {
      setUndoing(false);
      setUndoOpen(false);
    }
  }

  async function handleStatusChange(entry: WheelEntry, status: WheelStatus) {
    if (!isManager || status === entry.status) return;
    try {
      await updateStatus.mutateAsync({ entryId: entry.id, status });
      setSelected((current) => {
        if (status === "absent") return current.filter((id) => id !== entry.broker_id);
        return current.includes(entry.broker_id) ? current : [...current, entry.broker_id];
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o status.");
    }
  }

  async function handleRestore(entry: WheelEntry) {
    if (!isManager || restoringEntryId) return;
    setRestoringEntryId(entry.id);
    try {
      const { error } = await db.rpc("restore_attendance_entry", { _entry_id: entry.id });
      if (error) throw error;
      setSelected((current) => current.includes(entry.broker_id) ? current : [...current, entry.broker_id]);
      await refreshAttendanceData();
      const broker = brokerMap[entry.broker_id];
      toast.success(`${broker?.name ?? "Corretor"} retornou à roleta no final da fila.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível retornar o corretor à roleta.");
    } finally {
      setRestoringEntryId(null);
    }
  }

  async function handleExport() {
    if (!drawnAt || !activeEntries.length || exporting) return;
    setExporting(true);
    try {
      const width = 1600;
      const rowHeight = 142;
      const rowGap = 18;
      const listStartY = 330;
      const footerHeight = 120;
      const height = listStartY + activeEntries.length * (rowHeight + rowGap) + footerHeight;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Não foi possível preparar a imagem.");

      ctx.fillStyle = "#F7F9FC";
      ctx.fillRect(0, 0, width, height);
      const topGradient = ctx.createLinearGradient(0, 0, width, 0);
      topGradient.addColorStop(0, "#062B59");
      topGradient.addColorStop(0.7, "#0B3F78");
      topGradient.addColorStop(1, "#12B8BC");
      ctx.fillStyle = topGradient;
      ctx.fillRect(0, 0, width, 10);

      const logoData = await urlToDataUrl(logoAsset.url);
      if (logoData) {
        try {
          const logo = await loadImage(logoData);
          const maxWidth = 295;
          const maxHeight = 96;
          const ratio = Math.min(maxWidth / logo.width, maxHeight / logo.height);
          ctx.drawImage(logo, 88, 70, logo.width * ratio, logo.height * ratio);
        } catch {
          // A exportação continua sem o asset se o navegador bloquear a imagem.
        }
      }

      ctx.textAlign = "right";
      ctx.fillStyle = "#062B59";
      ctx.font = "700 38px Arial, sans-serif";
      ctx.fillText("Roleta de Atendimento", 1512, 104);
      ctx.fillStyle = "#64748B";
      ctx.font = "500 22px Arial, sans-serif";
      ctx.fillText(todayLabel, 1512, 142);

      ctx.textAlign = "left";
      ctx.fillStyle = "#0F172A";
      ctx.font = "700 26px Arial, sans-serif";
      ctx.fillText("ORDEM OFICIAL DE ATENDIMENTO", 88, 244);
      ctx.fillStyle = "#64748B";
      ctx.font = "400 20px Arial, sans-serif";
      ctx.fillText("Somente corretores com status PRESENTE podem ser o próximo atendimento", 88, 278);

      for (let index = 0; index < activeEntries.length; index += 1) {
        const entry = activeEntries[index];
        const broker = brokerMap[entry.broker_id];
        const name = broker?.name ?? "Corretor";
        const y = listStartY + index * (rowHeight + rowGap);
        const isNext = entry.id === nextAvailableEntryId;

        ctx.save();
        ctx.shadowColor = "rgba(15, 23, 42, 0.08)";
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 8;
        roundedRect(ctx, 88, y, 1424, rowHeight, 26);
        ctx.fillStyle = isNext ? "#FFFCF4" : "#FFFFFF";
        ctx.fill();
        ctx.restore();

        roundedRect(ctx, 88, y, 118, rowHeight, 26);
        ctx.fillStyle = isNext ? "#C89424" : "#062B59";
        ctx.fill();
        ctx.textAlign = "center";
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "800 34px Arial, sans-serif";
        ctx.fillText(ordinal(entry.draw_order), 147, y + 84);

        const avatarX = 262;
        const avatarY = y + rowHeight / 2;
        const avatarRadius = 38;
        let avatarDrawn = false;
        if (broker?.photo_url) {
          const avatarData = await urlToDataUrl(broker.photo_url);
          if (avatarData) {
            try {
              const avatar = await loadImage(avatarData);
              ctx.save();
              ctx.beginPath();
              ctx.arc(avatarX, avatarY, avatarRadius, 0, Math.PI * 2);
              ctx.clip();
              const side = Math.min(avatar.width, avatar.height);
              const sx = (avatar.width - side) / 2;
              const sy = (avatar.height - side) / 2;
              ctx.drawImage(avatar, sx, sy, side, side, avatarX - avatarRadius, avatarY - avatarRadius, avatarRadius * 2, avatarRadius * 2);
              ctx.restore();
              avatarDrawn = true;
            } catch {
              avatarDrawn = false;
            }
          }
        }

        if (!avatarDrawn) {
          ctx.beginPath();
          ctx.arc(avatarX, avatarY, avatarRadius, 0, Math.PI * 2);
          ctx.fillStyle = "#E7EEF6";
          ctx.fill();
          ctx.fillStyle = "#062B59";
          ctx.font = "700 22px Arial, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(initials(name), avatarX, avatarY + 8);
        }

        ctx.textAlign = "left";
        ctx.fillStyle = "#0F172A";
        ctx.font = "700 27px Arial, sans-serif";
        ctx.fillText(name, 330, y + 60);
        ctx.fillStyle = "#64748B";
        ctx.font = "400 18px Arial, sans-serif";
        ctx.fillText(
          isNext ? "PRÓXIMO ATENDIMENTO" : `Atualizado às ${new Date(entry.updated_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}`,
          330,
          y + 94,
        );

        const status = STATUS[entry.status];
        const pillWidth = 210;
        const pillX = 1240;
        const pillY = y + 45;
        roundedRect(ctx, pillX, pillY, pillWidth, 52, 26);
        ctx.fillStyle = status.bg;
        ctx.fill();
        ctx.textAlign = "center";
        ctx.fillStyle = status.fg;
        ctx.font = "700 17px Arial, sans-serif";
        ctx.fillText(status.label, pillX + pillWidth / 2, pillY + 33);
      }

      const footerY = listStartY + activeEntries.length * (rowHeight + rowGap) + 28;
      ctx.textAlign = "left";
      ctx.fillStyle = "#94A3B8";
      ctx.font = "400 17px Arial, sans-serif";
      ctx.fillText("ELEVE Gestão Imobiliária · Gestão de atendimento", 88, footerY);
      ctx.textAlign = "right";
      ctx.fillText(`Gerado em ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`, 1512, footerY);

      const link = document.createElement("a");
      link.download = `roleta-atendimento-${localDateKey()}.png`;
      link.href = canvas.toDataURL("image/png", 1);
      link.click();
      toast.success("Imagem da roleta exportada em PNG.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível exportar a imagem da roleta.");
    } finally {
      setExporting(false);
    }
  }

  function toggleBroker(brokerId: string) {
    if (!isManager) return;
    setSelected((current) =>
      current.includes(brokerId)
        ? current.filter((id) => id !== brokerId)
        : [...current, brokerId],
    );
  }

  return (
    <div className="space-y-8">
      <header className="relative overflow-hidden rounded-[2rem] border border-border/70 bg-gradient-to-br from-primary/[0.08] via-card to-accent/[0.1] p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-accent/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
              <Shuffle className="size-3.5" /> Atendimento do dia
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Roleta de atendimento</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Somente corretores com status PRESENTE ficam elegíveis para o próximo atendimento. VOLTA JÁ, EM VISITA e ATENDIMENTO preservam a posição, mas são automaticamente pulados enquanto estiverem indisponíveis.
            </p>
          </div>
          <div className="rounded-2xl border border-border/70 bg-background/80 px-4 py-3 text-sm shadow-sm">
            <p className="flex items-center gap-2 font-semibold capitalize"><CalendarCheck2 className="size-4 text-accent" /> {todayLabel}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {drawnAt ? `Último sorteio às ${new Date(drawnAt).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}` : "Nenhum sorteio realizado hoje"}
            </p>
            <p className="mt-1 text-[10px] font-semibold text-orange-500">Encerra automaticamente às 00:00 · Brasília</p>
          </div>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label={isManager ? "Selecionados" : "Na roleta do dia"} value={String(isManager ? selected.length : activeEntries.length)} icon={UserRoundCheck} />
        <StatCard label="Disponíveis agora" value={String(availableEntries.length)} icon={Users} tone="accent" />
        <StatCard label="Volta já" value={String(backSoonEntries.length)} icon={Clock3} />
        <StatCard label="Ausentes" value={String(absentEntries.length)} icon={Users} tone="warning" />
        <StatCard label="Status" value={drawnAt ? "Sorteada" : "Aguardando"} icon={Shuffle} />
      </div>

      {isManager ? <section className="rounded-[1.8rem] border border-border/70 bg-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">1. Monte a equipe do dia</p>
            <h2 className="mt-1 text-xl font-semibold">Adicionar corretores</h2>
            <p className="mt-1 text-sm text-muted-foreground">Marque quem participa da roleta. Os demais serão registrados como ausentes no histórico do dia.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setSelected((brokers.data ?? []).map((broker) => broker.id))}>Selecionar todos</Button>
            <Button variant="ghost" size="sm" onClick={() => setSelected([])}>Limpar</Button>
          </div>
        </div>

        {brokers.isLoading ? (
          <div className="flex items-center justify-center py-12"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {(brokers.data ?? []).map((broker) => {
              const checked = selected.includes(broker.id);
              return (
                <button
                  key={broker.id}
                  type="button"
                  onClick={() => toggleBroker(broker.id)}
                  className={cn(
                    "flex h-14 items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition-all",
                    checked
                      ? "border-emerald-500/40 bg-emerald-500/[0.06] shadow-sm"
                      : "border-border/70 bg-background hover:border-accent/40 hover:bg-secondary/35",
                  )}
                >
                  <div className={cn("flex size-6 shrink-0 items-center justify-center rounded-lg border", checked ? "border-emerald-500 bg-emerald-500 text-white" : "border-border bg-card")}>
                    {checked ? <Check className="size-3.5" /> : null}
                  </div>
                  <BrokerAvatar name={broker.name} photoUrl={broker.photo_url} className="size-8" />
                  <span className="min-w-0 truncate text-sm font-semibold">{broker.name}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-primary/15 bg-primary/[0.035] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold">{selected.length} corretor{selected.length === 1 ? "" : "es"} selecionado{selected.length === 1 ? "" : "s"}</p>
            <p className="text-xs text-muted-foreground">Um novo sorteio preserva os status Volta já, Em visita e Atendimento de quem continua selecionado.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            {drawnAt ? (
              <Button size="lg" variant="outline" onClick={() => setUndoOpen(true)} disabled={undoing || generating} className="border-destructive/30 text-destructive hover:bg-destructive/5 hover:text-destructive">
                {undoing ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
                Desfazer sorteio
              </Button>
            ) : null}
            <Button size="lg" onClick={handleGenerate} disabled={!selected.length || generating || undoing}>
              {generating ? <Loader2 className="size-4 animate-spin" /> : drawnAt ? <RefreshCw className="size-4" /> : <Shuffle className="size-4" />}
              {generating ? "Sorteando..." : "Gerar roleta"}
            </Button>
          </div>
        </div>
      </section> : null}

      {isManager ? (
        <AlertDialog open={undoOpen} onOpenChange={(open) => !undoing && setUndoOpen(open)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Desfazer o sorteio de hoje?</AlertDialogTitle>
              <AlertDialogDescription>
                A ordem sorteada{drawnAt ? ` às ${new Date(drawnAt).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}` : ""} será apagada e a roleta volta para "Aguardando". Os status dos corretores (presente, volta já, em visita, atendimento) são mantidos. O registro do sorteio desfeito fica guardado na auditoria, e o sorteio automático das 09:30 não roda mais hoje: o próximo sorteio é feito por você.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={undoing}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                disabled={undoing}
                onClick={(event) => { event.preventDefault(); void handleUndoDraw(); }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {undoing ? <Loader2 className="size-4 animate-spin" /> : null}
                Desfazer sorteio
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}

      <section className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">2. Resultado</p>
            <h2 className="mt-1 text-xl font-semibold">Ordem sorteada</h2>
            <p className="mt-1 text-sm text-muted-foreground">A ordem é preservada, mas o selo “Próximo atendimento” sempre pula quem não estiver PRESENTE.</p>
          </div>
          {drawnAt && activeEntries.length ? (
            <Button variant="outline" onClick={handleExport} disabled={exporting} className="shrink-0 border-primary/20 bg-card shadow-sm">
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              Exportar imagem
            </Button>
          ) : null}
        </div>

        {attendance.isLoading ? (
          <div className="surface flex items-center justify-center p-16"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
        ) : attendance.isError ? (
          <div role="alert" className="surface px-6 py-12 text-center text-sm text-rose-700">Não foi possível carregar a roleta de hoje. Atualize a página ou avise o gestor.</div>
        ) : activeEntries.length ? (
          <div className="overflow-hidden rounded-[1.8rem] border border-border/70 bg-card shadow-[0_22px_70px_-50px_rgba(15,23,42,.5)]">
            <div className="flex flex-col gap-2 border-b border-border/70 bg-secondary/25 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-accent" />
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Ordem oficial do dia</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{activeEntries.length} participante{activeEntries.length === 1 ? "" : "s"}</span>
                <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 font-bold text-emerald-700">{availableEntries.length} disponível{availableEntries.length === 1 ? "" : "is"}</span>
              </div>
            </div>

            <div className="divide-y divide-border/70">
              {activeEntries.map((entry) => {
                const broker = brokerMap[entry.broker_id];
                const changes = actualStatusChanges(history, entry.id, sessionDateKey);
                const isNext = entry.id === nextAvailableEntryId;
                const isUnavailable = entry.status !== "present";
                return (
                  <article key={entry.id} className={cn(
                    "group relative px-4 py-4 transition-colors sm:px-6",
                    isNext ? "bg-gradient-to-r from-amber-500/[0.055] via-card to-card" : isUnavailable ? "bg-zinc-50/45" : "hover:bg-secondary/20",
                  )}>
                    {isNext ? <div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-amber-400 to-amber-600" /> : null}
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
                      <div className="flex min-w-0 flex-1 items-center gap-4">
                        <div className={cn("num flex size-12 shrink-0 items-center justify-center rounded-2xl text-base font-extrabold shadow-sm", isNext ? "bg-amber-500 text-white" : "bg-primary text-primary-foreground")}>
                          {ordinal(entry.draw_order)}
                        </div>
                        <BrokerAvatar name={broker?.name ?? "Corretor"} photoUrl={broker?.photo_url} className={cn("size-12 ring-2 ring-background shadow-sm", isUnavailable && "opacity-75")} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-base font-semibold sm:text-lg">{broker?.name ?? "Corretor"}</p>
                            {isNext ? <span className="rounded-full bg-amber-500/12 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-amber-700">Próximo atendimento</span> : null}
                            {isUnavailable ? <span className="rounded-full bg-zinc-500/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.1em] text-zinc-600">fora da vez enquanto indisponível</span> : null}
                          </div>
                          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Clock3 className="size-3" /> Última atualização às {new Date(entry.updated_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center lg:justify-end">
                        <StatusChangeDots history={changes} />
                        {isManager ? <select
                          aria-label={`Status de ${broker?.name ?? "corretor"}`}
                          value={entry.status}
                          onChange={(event) => void handleStatusChange(entry, event.target.value as WheelStatus)}
                          disabled={updateStatus.isPending}
                          className={cn("h-9 min-w-36 rounded-full border-0 px-3 text-[10px] font-bold outline-none ring-1 ring-inset ring-black/[0.03]", STATUS[entry.status].className)}
                        >
                          {Object.entries(STATUS).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
                        </select> : <span className={cn("inline-flex h-9 items-center rounded-full px-3 text-[10px] font-bold", STATUS[entry.status].className)}>{STATUS[entry.status].label}</span>}
                        {!isManager ? <MyStatusRequestControl entryId={entry.id} brokerId={entry.broker_id} status={entry.status} /> : null}
                      </div>
                    </div>

                    {changes.length ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2 pl-16 sm:pl-28 xl:hidden">
                        <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Mudanças</span>
                        {changes.map((item) => (
                          <span key={item.id} className={cn("rounded-full px-2 py-1 text-[9px] font-bold", STATUS[item.status].className)}>
                            {STATUS[item.status].label} · {new Date(item.changed_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="surface px-6 py-16 text-center">
            <Shuffle className="mx-auto size-7 text-muted-foreground" />
            <p className="mt-3 text-sm font-semibold">A roleta de hoje ainda não foi gerada</p>
            <p className="mt-1 text-xs text-muted-foreground">{isManager ? "Selecione os corretores acima e clique em “Gerar roleta”." : "Acompanhe esta página: a roleta ficará visível assim que o gestor realizar o sorteio."}</p>
          </div>
        )}

        {activeEntries.length && !availableEntries.length ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
            <strong>Nenhum corretor está PRESENTE agora.</strong> A roleta não possui próximo atendimento até que pelo menos um participante volte ao status PRESENTE.
          </div>
        ) : null}

        {absentEntries.length ? (
          <div className="overflow-hidden rounded-[1.8rem] border border-rose-500/20 bg-card shadow-[0_22px_70px_-50px_rgba(15,23,42,.42)]">
            <div className="flex items-center justify-between border-b border-rose-500/15 bg-gradient-to-r from-rose-50 via-white to-white px-5 py-4 sm:px-6">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-rose-700">Ausentes hoje</p>
                <p className="mt-1 text-xs text-muted-foreground">Também fazem parte do registro oficial desta sessão e podem retornar ao final da fila.</p>
              </div>
              <span className="rounded-full bg-rose-500/10 px-3 py-1 text-[10px] font-bold text-rose-700">{absentEntries.length}</span>
            </div>

            <div className="divide-y divide-border/70">
              {absentEntries.map((entry) => {
                const broker = brokerMap[entry.broker_id];
                const changes = actualStatusChanges(history, entry.id, sessionDateKey);
                return (
                  <article key={entry.id} className="relative px-4 py-4 transition-colors hover:bg-rose-50/30 sm:px-6">
                    <div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-rose-400 to-rose-600" />
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
                      <div className="flex min-w-0 flex-1 items-center gap-4">
                        <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-rose-500/10 text-[10px] font-black uppercase text-rose-700 ring-1 ring-inset ring-rose-500/15">AUS.</div>
                        <BrokerAvatar name={broker?.name ?? "Corretor"} photoUrl={broker?.photo_url} className="size-12 ring-2 ring-background shadow-sm" />
                        <div className="min-w-0">
                          <p className="truncate text-base font-semibold sm:text-lg">{broker?.name ?? "Corretor"}</p>
                          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Clock3 className="size-3" /> Atualizado às {new Date(entry.updated_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:justify-end">
                        <StatusChangeDots history={changes} />
                        <span className="inline-flex h-9 items-center justify-center rounded-full bg-rose-500/10 px-4 text-[10px] font-bold text-rose-700 ring-1 ring-inset ring-rose-500/10">AUSENTE</span>
                        {isManager ? <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={restoringEntryId === entry.id}
                          onClick={() => void handleRestore(entry)}
                          className="rounded-full border-emerald-600/20 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 hover:text-emerald-900"
                        >
                          {restoringEntryId === entry.id ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                          Retornar à roleta
                        </Button> : null}
                        {!isManager ? <MyStatusRequestControl entryId={entry.id} brokerId={entry.broker_id} status={entry.status} /> : null}
                      </div>
                    </div>

                    {changes.length ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2 pl-16 sm:pl-28 xl:hidden">
                        <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Mudanças</span>
                        {changes.map((item) => (
                          <span key={item.id} className={cn("rounded-full px-2 py-1 text-[9px] font-bold", STATUS[item.status].className)}>
                            {STATUS[item.status].label} · {new Date(item.changed_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>

      {isManager ? <AttendanceMonthlyHistory /> : null}
    </div>
  );
}
