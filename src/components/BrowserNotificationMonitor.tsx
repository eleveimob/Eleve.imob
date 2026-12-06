import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentAccess } from "@/lib/management";
import { type FinancialPayment } from "@/lib/financial";
import { type Sale } from "@/lib/ranking";
import { saleAlertAllowed, saleAlertKey, saleAlertTag } from "@/lib/saleAlertRules";
import { useManagerSalesQueue } from "@/lib/saleApproval";
import { agendaTitle } from "@/lib/agenda";
import { useNewLeads } from "@/lib/todayVisits";
import { isNewLeadReminderDay, newLeadsSummary } from "@/lib/newLeads";
import { teamSaleAlerts } from "@/lib/saleApprovalRules";
import { BROWSER_NOTIFICATION_PERMISSION_EVENT, browserNotificationPermission, loadSeenDesktopNotificationKeys, markDesktopNotificationSeen, requestBrowserNotificationPermission, showBrowserNotification } from "@/lib/browserNotifications";
import { ensureWebPushSubscription } from "@/lib/webPush";

const db = supabase as any;
const POLL_MS = 30_000;
const DAY_MS = 24 * 60 * 60 * 1000;

type AppointmentRecord = { id: string; user_id: string; appointment_date: string; appointment_time: string | null; category: string; description: string };
type OwnFinancialResult = { payment_id: string; sale_id: string; property_code: string; sale_date: string; payment_status: string; paid_at: string | null; roles: string[]; own_amount: number };
type DesktopEvent = { key: string; tag?: string; title: string; body: string; path: string; requireInteraction?: boolean };

function localDateKey(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function addDays(date: Date, days: number) { const next = new Date(date); next.setDate(next.getDate() + days); return next; }
function fromLocalAppointment(date: string, time: string) { const [year, month, day] = date.slice(0, 10).split("-").map(Number); const [hour, minute] = time.slice(0, 5).split(":").map(Number); return new Date(year, month - 1, day, hour, minute); }
function money(value: number) { return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function dateBR(value: string) { const [year, month, day] = value.slice(0, 10).split("-"); return `${day}/${month}/${year}`; }
function timeBR(value: string | null) { return value ? value.slice(0, 5) : "sem horário"; }
function dateDifferenceInDays(later: string, earlier: string) { const laterMs = new Date(`${later.slice(0, 10)}T12:00:00`).getTime(); const earlierMs = new Date(`${earlier.slice(0, 10)}T12:00:00`).getTime(); return Math.round((laterMs - earlierMs) / DAY_MS); }

export function BrowserNotificationMonitor() {
  const access = useCurrentAccess();
  const userId = access.data?.userId ?? null;
  const brokerId = access.data?.brokerId ?? null;
  const isManager = access.data?.isManager ?? false;
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");

  useEffect(() => {
    setPermission(browserNotificationPermission());
    const update = () => setPermission(browserNotificationPermission());
    window.addEventListener(BROWSER_NOTIFICATION_PERMISSION_EVENT, update);
    return () => window.removeEventListener(BROWSER_NOTIFICATION_PERMISSION_EVENT, update);
  }, []);

  useEffect(() => {
    if (!userId || permission !== "granted") return;
    void ensureWebPushSubscription(userId).catch((error) => console.warn("Não foi possível sincronizar o Web Push do usuário.", error));
  }, [permission, userId]);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "default") return;
    let settled = false;
    const request = () => {
      if (settled || Notification.permission !== "default") return;
      settled = true;
      void requestBrowserNotificationPermission().catch(() => { settled = false; });
    };
    request();
    const retry = () => request();
    window.addEventListener("pointerdown", retry, { once: true, passive: true });
    window.addEventListener("keydown", retry, { once: true });
    window.addEventListener("touchstart", retry, { once: true, passive: true });
    return () => { window.removeEventListener("pointerdown", retry); window.removeEventListener("keydown", retry); window.removeEventListener("touchstart", retry); };
  }, []);

  const enabled = Boolean(userId && permission === "granted");
  const currentYear = new Date().getFullYear();

  const sales = useQuery({
    queryKey: ["desktop-notifications-sales", userId, brokerId, isManager],
    enabled, refetchInterval: POLL_MS, staleTime: 10_000,
    queryFn: async (): Promise<Sale[]> => {
      const since = localDateKey(addDays(new Date(), -3));
      const { data, error } = await db.from("sales").select("*").gte("sale_date", since).order("sale_date", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((sale: any) => ({ ...sale, sale_value: Number(sale.sale_value), is_fifty: Boolean(sale.is_fifty), fifty_broker_id: sale.fifty_broker_id ?? null })) as Sale[];
    },
  });

  const payments = useQuery({
    queryKey: ["desktop-notifications-payments", userId, brokerId, isManager, currentYear],
    enabled, refetchInterval: POLL_MS, staleTime: 10_000,
    queryFn: async (): Promise<FinancialPayment[] | OwnFinancialResult[]> => {
      if (isManager) {
        const { data, error } = await db.from("financial_payments").select("*").order("authorization_generated_at", { ascending: false });
        if (error) throw error;
        return (data ?? []) as FinancialPayment[];
      }
      const { data, error } = await db.rpc("my_financial_results", { _year: currentYear, _month: null });
      if (error) throw error;
      return (data ?? []).map((row: any) => ({ payment_id: String(row.payment_id), sale_id: String(row.sale_id), property_code: String(row.property_code), sale_date: String(row.sale_date), payment_status: String(row.payment_status), paid_at: row.paid_at ?? null, roles: Array.isArray(row.roles) ? row.roles.map(String) : [], own_amount: Number(row.own_amount) }));
    },
  });

  const appointments = useQuery({
    queryKey: ["desktop-notifications-appointments", userId, isManager], enabled, refetchInterval: POLL_MS, staleTime: 10_000,
    queryFn: async (): Promise<AppointmentRecord[]> => {
      const today = new Date(); const through = addDays(today, 2);
      const query = db.from("appointments").select("id,user_id,appointment_date,appointment_time,category,description").gte("appointment_date", localDateKey(today)).lte("appointment_date", localDateKey(through));
      const { data, error } = await query.eq("user_id", userId);
      if (error) throw error;
      return (data ?? []) as AppointmentRecord[];
    },
  });

  const managerSales = useManagerSalesQueue();
  const newLeads = useNewLeads(brokerId, enabled);

  const events = useMemo<DesktopEvent[]>(() => {
    if (!enabled) return [];
    const now = new Date(); const today = localDateKey(now); const items: DesktopEvent[] = [];
    const propertyBySale = Object.fromEntries((sales.data ?? []).map((sale) => [sale.id, sale.property_code]));

    // Venda: só o gestor, só a partir da data de corte e uma única vez por venda (a chave não muda com o status).
    for (const sale of sales.data ?? []) {
      if (!saleAlertAllowed(sale as Sale & { created_at?: string }, isManager)) continue;
      if (sale.status === "cancelled") continue;
      const age = dateDifferenceInDays(today, sale.sale_date);
      if (age < 0 || age > 2) continue;
      items.push({ key: saleAlertKey(sale.id), tag: saleAlertTag(sale.id), title: "Nova venda registrada", body: `${sale.property_code} · ${dateBR(sale.sale_date)} · ${money(Number(sale.sale_value))}.`, path: "/vendas" });
    }

    for (const sale of teamSaleAlerts(managerSales.sales)) items.push({ key: saleAlertKey(sale.id), tag: saleAlertTag(sale.id), title: "Nova venda da equipe", body: `${sale.property_code} · ${dateBR(sale.sale_date)} · ${money(sale.sale_value)}.`, path: "/gerencias" });

    for (const row of payments.data ?? []) {
      const managerRow = isManager && "id" in row;
      const paymentId = managerRow ? String((row as FinancialPayment).id) : String((row as OwnFinancialResult).payment_id);
      const status = String(row.payment_status);
      const propertyCode = managerRow ? propertyBySale[String((row as FinancialPayment).sale_id)] ?? "Venda" : String((row as OwnFinancialResult).property_code);
      if (status === "authorization_generated") {
        const generatedAt = managerRow ? (row as FinancialPayment).authorization_generated_at : null;
        const ageDays = generatedAt ? (Date.now() - new Date(generatedAt).getTime()) / DAY_MS : 0;
        if (!generatedAt || (ageDays >= 0 && ageDays <= 2)) items.push({ key: `payment:authorization:${paymentId}:${generatedAt ?? "available"}`, title: "Pagamento aguardando quitação", body: `${propertyCode} · autorização de pagamento pendente.`, path: "/financeiro", requireInteraction: true });
        items.push({ key: `payment:pending:${paymentId}:${today}`, title: "Pagamento pendente", body: `${propertyCode} · confira o Financeiro.`, path: "/financeiro" });
      }
      if (status === "paid" && row.paid_at) {
        const paidAge = (Date.now() - new Date(row.paid_at).getTime()) / DAY_MS;
        if (paidAge >= 0 && paidAge <= 2) items.push({ key: `payment:paid:${paymentId}:${row.paid_at}`, title: "Pagamento confirmado", body: `${propertyCode} · pagamento registrado${!managerRow && "own_amount" in row ? ` · ${money(Number(row.own_amount))}` : ""}.`, path: "/financeiro", requireInteraction: true });
      }
    }

    for (const appointment of appointments.data ?? []) {
      if (!appointment.appointment_time) continue;
      const startsAt = fromLocalAppointment(appointment.appointment_date, appointment.appointment_time);
      const minutes = (startsAt.getTime() - now.getTime()) / 60_000;
      if (minutes <= 0 || minutes > 24 * 60) continue;
      if (minutes <= 35) items.push({ key: `appointment:30m:${appointment.id}`, title: "Compromisso em 30 minutos", body: `${timeBR(appointment.appointment_time)} · ${agendaTitle(appointment.category, appointment.description)}.`, path: "/minha-agenda", requireInteraction: true });
      else if (minutes <= 24 * 60) items.push({ key: `appointment:24h:${appointment.id}`, title: "Compromisso nas próximas 24 horas", body: `${dateBR(appointment.appointment_date)} às ${timeBR(appointment.appointment_time)} · ${agendaTitle(appointment.category, appointment.description)}.`, path: "/minha-agenda" });
    }
    if (newLeads.data?.length && isNewLeadReminderDay(today) && now.getHours() >= 8) { const summary = newLeadsSummary(newLeads.data.map((lead) => lead.name)); items.push({ key: `lead:new:${today}`, tag: `lead-new-${today}`, title: summary.title, body: summary.body, path: "/controle-leads" }); }
    return items;
  }, [appointments.data, brokerId, enabled, isManager, payments.data, sales.data, managerSales.data, managerSales.enabled, newLeads.data]);

  useEffect(() => {
    if (!enabled || !userId || !events.length) return;
    const { storageKey, seen } = loadSeenDesktopNotificationKeys(userId);
    for (const event of events) { if (seen[event.key]) continue; markDesktopNotificationSeen(storageKey, seen, event.key); void showBrowserNotification(event); }
  }, [enabled, events, userId]);

  return null;
}
