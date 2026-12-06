import { currentCommercialMonth } from "@/lib/commercialPeriod";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotificationBadge } from "@/components/notifications/NotificationBadge";
import { NotificationPanel } from "@/components/notifications/NotificationPanel";
import { addMobilePrefix, isMobilePathname } from "@/lib/mobileMode";
import { TONE_PRIORITY, bellAriaLabel, groupNotifications, mergeReadIds, parseReadIds, saoPauloDateKey, type CenterNotification } from "@/lib/notificationCenter";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { isResetAuthorized, usePasswordResets, usePendingAccessUsers } from "@/lib/accessReview";
import { useBrokerBirthdaysUpcoming } from "@/lib/brokerPrivate";
import { captureShareForBroker } from "@/lib/fifty";
import { useAllCaptures, useCaptures, useCurrentAccess, useMonthlyGoals, useOpportunities, usePendingCaptures } from "@/lib/management";
import { useBrokers, useSales } from "@/lib/queries";
import { saleShareForBroker } from "@/lib/ranking";
import { saleAlertAllowed } from "@/lib/saleAlertRules";
import { useManagerSalesQueue } from "@/lib/saleApproval";
import { agendaTitle } from "@/lib/agenda";
import { useLowParticipation } from "@/lib/dutyScheduleData";
import { useNewLeads, useSharedLeads, useTodayVisits } from "@/lib/todayVisits";
import { isNewLeadReminderDay, newLeadsSummary } from "@/lib/newLeads";
import { visitParts } from "@/lib/leadVisit";
import { pendingDecisions, teamSaleAlerts } from "@/lib/saleApprovalRules";
import { supabase } from "@/integrations/supabase/client";

type AppNotification = CenterNotification;

type AppointmentRow = { id: string; user_id: string; appointment_date: string; appointment_time: string | null; category: string; description: string; created_at: string };
type FinancialRow = { id?: string; payment_id?: string; sale_id: string; property_code?: string; payment_status: string; paid_at: string | null; own_amount?: number; authorization_generated_at?: string };
const db = supabase as any;

function localDateKey(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function dayDifference(laterDate: string, earlierDate: string) { const later = Date.parse(`${laterDate.slice(0, 10)}T00:00:00Z`); const earlier = Date.parse(`${earlierDate.slice(0, 10)}T00:00:00Z`); return Math.round((later - earlier) / 86_400_000); }
function formatShortDate(value: string) { return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${value.slice(0, 10)}T12:00:00`)); }
function timeBR(value: string | null) { return value ? value.slice(0, 5) : "sem horário"; }
function appointmentStart(item: AppointmentRow) { if (!item.appointment_time) return null; const [y, m, d] = item.appointment_date.slice(0, 10).split("-").map(Number); const [h, min] = item.appointment_time.slice(0, 5).split(":").map(Number); return new Date(y, m - 1, d, h, min); }
function money(value: number) { return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }

export function NotificationBell({ isManager, brokerId, userId }: { isManager: boolean; brokerId: string | null; userId?: string }) {
  const now = new Date(); const currentYear = now.getFullYear(); const currentMonth = now.getMonth() + 1; const today = saoPauloDateKey(now) ?? localDateKey(now); const shownIds = useRef<string[]>([]);
  const capturePeriodNow = currentCommercialMonth(now);
  const storageKey = `eleve-notifications-read:${userId || "session"}`;
  // Conta de desenvolvedor (modo desligado) também é avisada de cadastros pendentes: ela os aprova.
  const currentAccess = useCurrentAccess().data;
  const canReviewAccess = Boolean(currentAccess?.developer?.enabled);
  // Pedidos de aprovação de captação: só gerente e subgerente (da equipe deles); o gestor não recebe.
  const canApproveCaptures = Boolean(currentAccess?.approved && currentAccess.role === "gerente" && !currentAccess.isManager);
  const brokers = useBrokers(); const sales = useSales(); const captures = useCaptures(capturePeriodNow.year, capturePeriodNow.month); const allCaptures = useAllCaptures(capturePeriodNow.year, capturePeriodNow.month); const pendingCaptures = usePendingCaptures(canApproveCaptures); const opportunities = useOpportunities(); const pendingUsers = usePendingAccessUsers(isManager || canReviewAccess);
  const passwordResets = usePasswordResets(isManager || canReviewAccess); const goals = useMonthlyGoals(currentMonth, currentYear); const upcomingBirthdays = useBrokerBirthdaysUpcoming(isManager);
  // Gerente e subgerente: vendas cadastradas pela equipe e o que falta assinar.
  const managerSales = useManagerSalesQueue();
  const todayVisits = useTodayVisits(brokerId);
  const newLeads = useNewLeads(brokerId);
  const sharedLeads = useSharedLeads(brokerId);
  const lowDuty = useLowParticipation(Boolean(userId));
  const [open, setOpen] = useState(false); const [readIds, setReadIds] = useState<string[]>([]); const [hydrated, setHydrated] = useState(false); const [offline, setOffline] = useState(false);

  useEffect(() => { try { setReadIds(parseReadIds(window.localStorage.getItem(storageKey))); } catch { setReadIds([]); } finally { setHydrated(true); } }, [storageKey]);
  useEffect(() => { const sync = () => setOffline(typeof navigator !== "undefined" && navigator.onLine === false); sync(); window.addEventListener("online", sync); window.addEventListener("offline", sync); return () => { window.removeEventListener("online", sync); window.removeEventListener("offline", sync); }; }, []);

  const appointments = useQuery({
    queryKey: ["notification-appointments", userId, isManager], enabled: Boolean(userId), refetchInterval: 30_000, staleTime: 10_000,
    queryFn: async (): Promise<AppointmentRow[]> => {
      const query = db.from("appointments").select("id,user_id,appointment_date,appointment_time,category,description,created_at").order("appointment_date", { ascending: true }).order("appointment_time", { ascending: true, nullsFirst: false });
      // Agenda pessoal: cada conta é avisada só dos próprios compromissos.
      const { data, error } = await query.eq("user_id", userId);
      if (error) throw error; return (data ?? []) as AppointmentRow[];
    },
  });
  const payments = useQuery({
    queryKey: ["notification-payments", userId, isManager, currentYear], enabled: Boolean(userId), refetchInterval: 30_000, staleTime: 10_000,
    queryFn: async (): Promise<FinancialRow[]> => {
      if (isManager) { const { data, error } = await db.from("financial_payments").select("id,sale_id,payment_status,paid_at,authorization_generated_at").order("authorization_generated_at", { ascending: false }); if (error) throw error; return (data ?? []) as FinancialRow[]; }
      const { data, error } = await db.rpc("my_financial_results", { _year: currentYear, _month: null }); if (error) throw error; return (data ?? []).map((row: any) => ({ payment_id: String(row.payment_id), sale_id: String(row.sale_id), property_code: String(row.property_code), payment_status: String(row.payment_status), paid_at: row.paid_at ?? null, own_amount: Number(row.own_amount) }));
    },
  });

  const brokerMap = useMemo(() => Object.fromEntries((brokers.data ?? []).map((broker) => [broker.id, broker.name])), [brokers.data]);
  const saleMap = useMemo(() => Object.fromEntries((sales.data ?? []).map((sale) => [sale.id, sale.property_code])), [sales.data]);

  const notifications = useMemo<AppNotification[]>(() => {
    const items: AppNotification[] = [];
    if (newLeads.data?.length && isNewLeadReminderDay(today)) { const summary = newLeadsSummary(newLeads.data.map((lead) => lead.name)); items.push({ id: `lead-new-${today}`, title: summary.title, description: summary.body, href: "/controle-leads", tone: "warning", kind: "appointment" }); }
    if (lowDuty.data?.notify && lowDuty.data.brokers.length) items.push({ id: `duty-low-${today}`, title: "Poucos plantões na equipe", description: lowDuty.data.brokers.slice(0, 3).map((item) => `${item.name} (${item.shifts})`).join(", ") + (lowDuty.data.brokers.length > 3 ? ` e mais ${lowDuty.data.brokers.length - 3}` : ""), href: "/escalas", tone: "warning", kind: "appointment" });
    for (const lead of sharedLeads.data ?? []) items.push({ id: `lead-fifty-${lead.id}`, title: "Novo lead Fifty com você", description: [lead.name, lead.property_code].filter(Boolean).join(" · "), href: "/controle-leads", tone: "warning", kind: "appointment" });
    for (const visit of todayVisits.data ?? []) items.push({ id: `lead-visit-${visit.id}-${visit.visit_at}`, title: `Visita hoje às ${visitParts(visit.visit_at).time}`, description: [visit.name, visit.property_code].filter(Boolean).join(" · "), href: "/controle-leads", tone: "urgent", kind: "appointment" });
    if (isManager) for (const birthday of upcomingBirthdays.data ?? []) { const days = birthday.days_until; if (days >= 1 && days <= 3) items.push({ id: `birthday-${birthday.broker_id}-${birthday.next_birthday}`, title: days === 1 ? "Aniversário amanhã" : `Aniversário em ${days} dias`, description: `${birthday.broker_name} faz aniversário em ${formatShortDate(birthday.next_birthday)}.`, href: `/corretores/${birthday.broker_id}`, tone: "info", kind: "birthday" }); }

    for (const opportunity of opportunities.data ?? []) {
      if (!opportunity.active) continue;
      const age = dayDifference(opportunity.expires_at ?? today, today);
      if (opportunity.expires_at && age >= 0 && age <= 5) items.push({ id: `opportunity-expiry-${opportunity.id}-${opportunity.expires_at}`, title: age === 0 ? "Oportunidade vence hoje" : `Oportunidade vence em ${age} dia${age === 1 ? "" : "s"}`, description: `${opportunity.title} · ${opportunity.expires_at ? formatShortDate(opportunity.expires_at) : "vigência ativa"}.`, href: "/oportunidades", tone: age <= 1 ? "urgent" : "warning", kind: "opportunity" });
      const createdAt = (opportunity as any).created_at as string | undefined;
      if (createdAt && Date.now() - Date.parse(createdAt) <= 3 * 86_400_000) items.push({ id: `opportunity-created-${opportunity.id}`, title: "Nova oportunidade disponível", description: opportunity.property_code ? `${opportunity.title} · imóvel ${opportunity.property_code}.` : opportunity.title, href: "/oportunidades", tone: "success", kind: "opportunity", at: createdAt });
    }

    // Venda: só o gestor, só a partir da data de corte, uma por venda.
    for (const sale of (sales.data ?? []).filter((sale) => saleAlertAllowed(sale as typeof sale & { created_at?: string }, isManager) && sale.status !== "cancelled").slice(0, 10)) {
      const age = dayDifference(today, sale.sale_date); if (age < 0 || age > 3) continue;
      const share = !isManager && brokerId ? saleShareForBroker(sale, brokerId) : 1;
      items.push({ id: `sale-${sale.id}-${sale.status}`, title: sale.status === "signed" ? "Venda confirmada" : "Nova venda registrada", description: isManager ? `${brokerMap[sale.broker_id] ?? "Corretor"} · ${sale.property_code} · ${formatShortDate(sale.sale_date)} · ${money(Number(sale.sale_value))}.` : `Sua participação${share === 0.5 ? " de 50%" : ""} · ${sale.property_code} · ${formatShortDate(sale.sale_date)}.`, href: "/vendas", tone: sale.status === "signed" ? "success" : "info", kind: "sale", at: (sale as { created_at?: string }).created_at ?? sale.sale_date });
    }

    for (const sale of teamSaleAlerts(managerSales.sales).slice(0, 10)) items.push({ id: `team-sale-${sale.id}`, title: "Nova venda da equipe", description: `${brokerMap[sale.broker_id] ?? "Corretor"} · ${sale.property_code} · ${formatShortDate(sale.sale_date)} · ${money(sale.sale_value)}.`, href: "/gerencias", tone: "info", kind: "sale", at: sale.created_at });
    const toSign = pendingDecisions(managerSales.sales);
    if (toSign.length) items.push({ id: `sale-approval-${toSign.map((sale) => sale.id).join("-")}`, title: toSign.length === 1 ? "1 venda aguardando assinatura" : `${toSign.length} vendas aguardando assinatura`, description: "Aprove ou marque como assinada.", href: "/gerencias", tone: "warning", kind: "sale" });

    for (const appointment of appointments.data ?? []) {
      const start = appointmentStart(appointment); const minutes = start ? (start.getTime() - now.getTime()) / 60_000 : null;
      if (minutes !== null && minutes > 0 && minutes <= 30) items.push({ id: `appointment-30m-${appointment.id}`, title: "Compromisso em até 30 minutos", description: `${timeBR(appointment.appointment_time)} · ${agendaTitle(appointment.category, appointment.description)}.`, href: "/minha-agenda", tone: "urgent", kind: "appointment" });
      else if (minutes !== null && minutes > 30 && minutes <= 24 * 60) items.push({ id: `appointment-24h-${appointment.id}`, title: "Compromisso nas próximas 24 horas", description: `${formatShortDate(appointment.appointment_date)} às ${timeBR(appointment.appointment_time)} · ${agendaTitle(appointment.category, appointment.description)}.`, href: "/minha-agenda", tone: "warning", kind: "appointment" });
    }

    for (const payment of payments.data ?? []) {
      const property = payment.property_code ?? saleMap[payment.sale_id] ?? "Venda";
      if (payment.payment_status === "authorization_generated") items.push({ id: `payment-pending-${payment.id ?? payment.payment_id}`, title: "Pagamento pendente", description: `${property} · autorização aguardando quitação${payment.own_amount ? ` · ${money(payment.own_amount)}` : ""}.`, href: "/financeiro", tone: "warning", kind: "payment", at: payment.authorization_generated_at });
      if (payment.payment_status === "paid" && payment.paid_at && Date.now() - Date.parse(payment.paid_at) <= 3 * 86_400_000) items.push({ id: `payment-paid-${payment.id ?? payment.payment_id}-${payment.paid_at}`, title: "Pagamento confirmado", description: `${property} · pagamento registrado${payment.own_amount ? ` · ${money(payment.own_amount)}` : ""}.`, href: "/financeiro", tone: "success", kind: "payment", at: payment.paid_at });
    }

    for (const capture of (captures.data ?? []).filter((capture) => !(!isManager && brokerId && captureShareForBroker(capture as any, brokerId) <= 0)).slice(0, 5)) { const share = !isManager && brokerId ? captureShareForBroker(capture as any, brokerId) : 1; const age = dayDifference(today, capture.captured_at); if (age >= 0 && age <= 2) items.push({ id: `capture-${capture.id}`, title: share === 0.5 ? "Captação Fifty cadastrada" : "Captação cadastrada", description: isManager ? `${brokerMap[capture.broker_id] ?? "Corretor"} · ${capture.property_code} · ${formatShortDate(capture.captured_at)}.` : `Sua participação${share === 0.5 ? " de 0,5 captação" : ""} · ${capture.property_code} · ${formatShortDate(capture.captured_at)}.`, href: "/captacoes", tone: "info", kind: "capture", at: capture.captured_at }); }

    // Aprovação de captações: o gerente/gestor vê a fila; o corretor vê o resultado das decisões recentes.
    const pendingCaptureList = pendingCaptures.data ?? [];
    if (canApproveCaptures && pendingCaptureList.length) items.push({ id: `capture-approval-${pendingCaptureList.map((capture) => capture.id).join("-")}`, title: pendingCaptureList.length === 1 ? "1 captação aguardando aprovação" : `${pendingCaptureList.length} captações aguardando aprovação`, description: "Só contam nos resultados depois de aprovadas.", href: "/gerencias", tone: "urgent", kind: "capture" });
    if (brokerId) for (const capture of (allCaptures.data ?? []).filter((capture) => capture.broker_id === brokerId && capture.decided_at && capture.approval_status !== "pending" && Date.now() - Date.parse(capture.decided_at) <= 3 * 86_400_000 && capture.decided_by !== userId).slice(0, 5)) {
      const rejected = capture.approval_status === "rejected";
      items.push({ id: `capture-decision-${capture.id}-${capture.approval_status}`, title: rejected ? "Captação recusada" : "Captação aprovada", description: rejected ? `${capture.property_code} · ${capture.rejection_reason ?? "sem motivo informado"}` : `${capture.property_code} · já conta nos seus resultados.`, href: "/captacoes", tone: rejected ? "warning" : "success", kind: "capture", at: capture.decided_at });
    }
    const resetList = (passwordResets.data ?? []).filter((request) => !isResetAuthorized(request));
    if ((isManager || canReviewAccess) && resetList.length) items.push({ id: `password-reset-${resetList.map((request) => request.id).join("-")}`, title: resetList.length === 1 ? "1 pedido de nova senha aguardando autorização" : `${resetList.length} pedidos de nova senha aguardando autorização`, description: "Autorize na Central para o usuário seguir sozinho.", href: "/dashboard", tone: "warning", kind: "access" });
    const pendingList = pendingUsers.data ?? [];
    if ((isManager || canReviewAccess) && pendingList.length) { const count = pendingList.length; items.push({ id: `access-pending-${count}-${pendingList.map((user) => user.id).join("-")}`, title: count === 1 ? "1 acesso aguardando autorização" : `${count} acessos aguardando autorização`, description: "Há novos usuários aguardando decisão do gestor.", href: "/dashboard", tone: "warning", kind: "access" }); }

    const lastDay = new Date(currentYear, currentMonth, 0).getDate(); const daysToClose = lastDay - now.getDate();
    if (daysToClose >= 0 && daysToClose <= 3) { const relevantGoals = (goals.data ?? []).filter((goal) => goal.sales_target > 0 && (isManager || !brokerId || goal.broker_id === brokerId)); const outstanding = relevantGoals.filter((goal) => { const actual = (sales.data ?? []).filter((sale) => sale.status === "signed" && Number(sale.sale_date.slice(0, 4)) === currentYear && Number(sale.sale_date.slice(5, 7)) === currentMonth).reduce((total, sale) => total + saleShareForBroker(sale, goal.broker_id), 0); return actual < goal.sales_target; }); if (outstanding.length) items.push({ id: `goal-close-${currentYear}-${currentMonth}`, title: daysToClose === 0 ? "Metas fecham hoje" : `Metas fecham em ${daysToClose} dia${daysToClose === 1 ? "" : "s"}`, description: isManager ? `${outstanding.length} corretor${outstanding.length === 1 ? " ainda não atingiu" : "es ainda não atingiram"} a meta de vendas.` : "Sua meta mensal ainda não foi atingida.", href: isManager ? "/metas" : "/dashboard", tone: daysToClose <= 1 ? "urgent" : "warning", kind: "goal" }); }

    return items.sort((a, b) => TONE_PRIORITY[a.tone] - TONE_PRIORITY[b.tone]).slice(0, 40);
  }, [appointments.data, allCaptures.data, pendingCaptures.data, userId, brokerId, brokerMap, captures.data, currentMonth, currentYear, goals.data, isManager, now, opportunities.data, payments.data, pendingUsers.data, passwordResets.data, canApproveCaptures, canReviewAccess, managerSales.data, managerSales.enabled, saleMap, sales.data, today, upcomingBirthdays.data, todayVisits.data, newLeads.data, sharedLeads.data, lowDuty.data]);

  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unreadIds = useMemo(() => new Set(hydrated ? notifications.filter((item) => !readSet.has(item.id)).map((item) => item.id) : []), [hydrated, notifications, readSet]);
  const unreadCount = unreadIds.size;
  const groups = useMemo(() => groupNotifications(notifications, now), [notifications, now]);
  const loading = [brokers, sales, opportunities, appointments, payments].some((query) => query.isLoading);
  const hasError = appointments.isError || payments.isError || sales.isError || opportunities.isError;

  function persist(ids: string[]) { setReadIds(ids); try { window.localStorage.setItem(storageKey, JSON.stringify(ids)); } catch { /* só melhora a experiência; sem armazenamento, o aviso volta como novo */ } }
  function markAllRead() { persist(mergeReadIds(readIds, notifications.map((item) => item.id))); }
  function markOneRead(id: string) { if (!readSet.has(id)) persist(mergeReadIds(readIds, [id])); }
  /** Fecha o painel e dá por vistas as que estavam à mostra; abrir não apaga as novas antes de o usuário vê-las. */
  function handleOpenChange(nextOpen: boolean) { setOpen(nextOpen); if (nextOpen) shownIds.current = notifications.map((item) => item.id); else if (shownIds.current.length) { persist(mergeReadIds(readIds, shownIds.current)); shownIds.current = []; } }
  const resolveHref = (href: string) => (typeof window !== "undefined" && isMobilePathname(window.location.pathname) ? addMobilePrefix(href) : href);

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" className="relative size-11 rounded-full sm:size-10" aria-label={bellAriaLabel(unreadCount)}>
          <Bell className="size-4" aria-hidden="true" />
          <NotificationBadge count={unreadCount} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} collisionPadding={8} className="w-[min(calc(100vw-1rem),26rem)] overflow-hidden rounded-2xl p-0 shadow-xl">
        <NotificationPanel groups={groups} unreadIds={unreadIds} now={now} loading={loading} hasError={hasError} offline={offline} onMarkAllRead={markAllRead} onOpenItem={(item) => { markOneRead(item.id); setOpen(false); }} resolveHref={resolveHref} />
      </PopoverContent>
    </Popover>
  );
}
