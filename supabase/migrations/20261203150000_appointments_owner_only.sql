-- Agenda pessoal: cada conta lê e altera somente os próprios compromissos (nem gestor nem modo desenvolvedor).
-- As políticas eleve_appointment_self_* (user_id = auth.uid()) permanecem.
DROP POLICY IF EXISTS eleve_admin_appointments ON public.appointments;
DROP POLICY IF EXISTS developer_mode_read ON public.appointments;
