import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { AttendanceApprovalCenter } from "@/components/AttendanceApprovalCenter";

import { useProfileThemeSync } from "@/lib/themeSync";

// Área privada: a sessão só existe no navegador, então o servidor não desenha nada aqui (evita o piscar e o erro de hidratação).
export const Route = createFileRoute("/_authenticated")({ ssr: false, component: PublicLayout });

function PublicLayout() {
  useProfileThemeSync();
  return <AppShell><AttendanceApprovalCenter /><Outlet /></AppShell>;
}
