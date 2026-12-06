import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type AttendanceHistoryStatus = "present" | "back_soon" | "visit" | "service" | "absent" | "not_registered";

export type AttendanceMonthlyChange = {
  status: Exclude<AttendanceHistoryStatus, "not_registered">;
  changed_at: string;
};

export type AttendanceMonthlyBrokerSummary = {
  broker_id: string;
  broker_name: string;
  photo_url: string | null;
  recorded_days: number;
  presence_days: number;
  visits: number;
  services: number;
  absence_days: number;
  first_positions: number;
  status_changes: number;
};

export type AttendanceMonthlyDayBroker = {
  broker_id: string;
  broker_name: string;
  photo_url: string | null;
  draw_order: number | null;
  initial_status: AttendanceHistoryStatus;
  final_status: AttendanceHistoryStatus;
  updated_at: string | null;
  changes: AttendanceMonthlyChange[];
};

export type AttendanceMonthlyDay = {
  date: string;
  drawn_at: string | null;
  closed_at: string | null;
  brokers: AttendanceMonthlyDayBroker[];
};

export type AttendanceMonthlyReport = {
  year: number;
  month: number;
  generated_at: string;
  days_count: number;
  summary: AttendanceMonthlyBrokerSummary[];
  daily_history: AttendanceMonthlyDay[];
};

function normalizeReport(raw: any, month: number, year: number): AttendanceMonthlyReport {
  return {
    year: Number(raw?.year ?? year),
    month: Number(raw?.month ?? month),
    generated_at: String(raw?.generated_at ?? new Date().toISOString()),
    days_count: Number(raw?.days_count ?? 0),
    summary: Array.isArray(raw?.summary)
      ? raw.summary.map((item: any) => ({
          broker_id: String(item.broker_id ?? ""),
          broker_name: String(item.broker_name ?? "Corretor"),
          photo_url: item.photo_url ? String(item.photo_url) : null,
          recorded_days: Number(item.recorded_days ?? 0),
          presence_days: Number(item.presence_days ?? 0),
          visits: Number(item.visits ?? 0),
          services: Number(item.services ?? 0),
          absence_days: Number(item.absence_days ?? 0),
          first_positions: Number(item.first_positions ?? 0),
          status_changes: Number(item.status_changes ?? 0),
        }))
      : [],
    daily_history: Array.isArray(raw?.daily_history)
      ? raw.daily_history.map((day: any) => ({
          date: String(day.date ?? ""),
          drawn_at: day.drawn_at ? String(day.drawn_at) : null,
          closed_at: day.closed_at ? String(day.closed_at) : null,
          brokers: Array.isArray(day.brokers)
            ? day.brokers.map((broker: any) => ({
                broker_id: String(broker.broker_id ?? ""),
                broker_name: String(broker.broker_name ?? "Corretor"),
                photo_url: broker.photo_url ? String(broker.photo_url) : null,
                draw_order: broker.draw_order == null ? null : Number(broker.draw_order),
                initial_status: String(broker.initial_status ?? "not_registered") as AttendanceHistoryStatus,
                final_status: String(broker.final_status ?? "not_registered") as AttendanceHistoryStatus,
                updated_at: broker.updated_at ? String(broker.updated_at) : null,
                changes: Array.isArray(broker.changes)
                  ? broker.changes.map((change: any) => ({
                      status: String(change.status) as AttendanceMonthlyChange["status"],
                      changed_at: String(change.changed_at),
                    }))
                  : [],
              }))
            : [],
        }))
      : [],
  };
}

export async function fetchAttendanceMonthlyReport(month: number, year: number) {
  const { data, error } = await db.rpc("attendance_monthly_report_json", {
    _year: year,
    _month: month,
  });
  if (error) throw error;
  return normalizeReport(data, month, year);
}

export function useAttendanceMonthlyReport(month: number, year: number, enabled = true) {
  return useQuery({
    queryKey: ["attendance-monthly-report", year, month],
    enabled,
    queryFn: () => fetchAttendanceMonthlyReport(month, year),
    staleTime: 30_000,
  });
}
