-- ELEVE - ROLETA LIVE TABLET (AUTOATENDIMENTO PUBLICO)
-- Execute TODO este script de uma vez no SQL Editor do Lovable Cloud / Supabase.
-- Seguro para executar novamente: o script e idempotente.

-- Objetivo:
-- Permitir que qualquer pessoa, a partir do link publico /roleta-tablet
-- (sem login), altere o status de QUALQUER corretor participante da roleta
-- de hoje entre Presente, Ausente, Volta Ja, Em Visita e Atendimento.
-- Pensado para um tablet fixo na recepcao do escritorio, onde o proprio
-- corretor toca no proprio nome e ajusta a situacao.
--
-- A leitura publica ja existe (attendance_live_snapshot, instalada pelo
-- script INSTALL_ROLETA_LIVE.sql). Este script cria apenas a funcao de
-- escrita publica, restrita a mudanca de status da roleta do dia atual.

CREATE OR REPLACE FUNCTION public.update_attendance_status_kiosk(
  _entry_id uuid,
  _status public.attendance_status
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today_sp date := public.attendance_local_date();
BEGIN
  PERFORM public.close_expired_attendance_days();

  UPDATE public.attendance_entries e
  SET
    status = _status,
    draw_order = CASE WHEN _status = 'absent' THEN NULL ELSE e.draw_order END,
    updated_at = clock_timestamp()
  FROM public.attendance_days d
  WHERE e.id = _entry_id
    AND d.id = e.day_id
    AND d.attendance_date = today_sp
    AND d.closed_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro da roleta atual não encontrado.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_attendance_status_kiosk(uuid, public.attendance_status) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_attendance_status_kiosk(uuid, public.attendance_status) TO anon, authenticated, service_role;

SELECT
  'ROLETA LIVE TABLET INSTALADA' AS status,
  '/roleta-tablet' AS link_publico,
  'anonimo + leitura e escrita apenas do status do dia atual' AS acesso;
