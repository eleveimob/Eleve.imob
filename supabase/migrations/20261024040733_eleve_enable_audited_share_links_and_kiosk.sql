-- Completar RPCs de links compartilhados e roleta sem permitir login admin anônimo.
DO $protect$
DECLARE fd text; fn regprocedure;
BEGIN
  -- Usuários comuns não podem criar links de captacao em nome de outros corretores.
  FOR fn IN
    SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='create_capture_authorization_link'
  LOOP
    SELECT pg_get_functiondef(fn) INTO fd;
    IF position('Somente gestor autorizado pode criar links.' in fd) = 0 THEN
      IF position('IF auth.uid() IS NULL THEN' in fd) = 0 THEN
        RAISE EXCEPTION 'Função de criação de links mudou; revisão necessária.';
      END IF;
      EXECUTE replace(fd,'IF auth.uid() IS NULL THEN',
        E'IF NOT public.is_admin() THEN RAISE EXCEPTION ''Somente gestor autorizado pode criar links.''; END IF;\n  IF auth.uid() IS NULL THEN');
    END IF;
  END LOOP;

  -- Mesmo quando o quiosque é aberto no navegador, alterar o estado da roleta
  -- não pode depender somente de um UUID de registro.
  SELECT pg_get_functiondef('public.update_attendance_status_kiosk(uuid,public.attendance_status)'::regprocedure) INTO fd;
  IF position('Somente gestor autorizado pode alterar a roleta.' in fd) = 0 THEN
    EXECUTE replace(fd,'BEGIN' || chr(10) || '  PERFORM public.close_expired_attendance_days();',
       E'BEGIN\n  IF NOT public.is_admin() THEN RAISE EXCEPTION ''Somente gestor autorizado pode alterar a roleta.''; END IF;\n  PERFORM public.close_expired_attendance_days();');
  END IF;

  -- pgcrypto encontra-se no esquema extensions do Supabase; o quiosque
  -- usa credencial conferida no servidor e 8 tentativas/5 min por corretor.
  SELECT pg_get_functiondef('public.checkin_attendance_kiosk(uuid,text)'::regprocedure) INTO fd;
  IF position('extensions.crypt(_password, u.encrypted_password)' in fd) = 0 THEN
    IF position('crypt(_password, u.encrypted_password)' in fd) = 0 THEN
      RAISE EXCEPTION 'Assinatura crypt inesperada no quiosque.';
    END IF;
    EXECUTE replace(fd, 'crypt(_password, u.encrypted_password)',
      'extensions.crypt(_password, u.encrypted_password)');
  END IF;

  -- Evita recebimento de imagens base64 de dezenas de megabytes por links
  -- de autorização públicos.
  SELECT pg_get_functiondef('public.submit_capture_authorization(uuid,jsonb)'::regprocedure) INTO fd;
  IF position('Payload da autorização excede o limite seguro.' in fd) = 0 THEN
    IF position('BEGIN' || chr(10) || '  SELECT status, expires_at' in fd) = 0 THEN
      RAISE EXCEPTION 'Função de submissão alterada; revisão necessária.';
    END IF;
    EXECUTE replace(fd, 'BEGIN' || chr(10) || '  SELECT status, expires_at',
      E'BEGIN\n  IF octet_length(_payload::text) > 8000000 THEN RAISE EXCEPTION ''Payload da autorização excede o limite seguro.''; END IF;\n  SELECT status, expires_at');
  END IF;
END $protect$;

-- RPCs de uso administrativo e de corretor autenticado.
GRANT EXECUTE ON FUNCTION public.create_capture_authorization_link(text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_capture_authorization_link(text,uuid,uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_attendance_status_kiosk(uuid,public.attendance_status) TO authenticated;

-- Links com códigos aleatórios e validade: podem ser abertos pela pessoa convidada.
-- A submissão de captacao só é aceita em links com status 'pending' não expirados.
GRANT EXECUTE ON FUNCTION public.get_public_broker_signature_link(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_capture_authorization_link(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_meeting_agenda(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_broker_signature_link(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_capture_authorization(text,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_capture_authorization(uuid,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_public_meeting_agenda_item(text,uuid,boolean) TO anon,authenticated;

-- Quiosque: autentica senha contra hash de usuário, limita tentativas
-- e não retorna informações privadas. Atualização de status não recebe anon.
GRANT EXECUTE ON FUNCTION public.checkin_attendance_kiosk(uuid,text) TO anon,authenticated;
