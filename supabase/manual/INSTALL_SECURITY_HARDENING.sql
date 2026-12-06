-- ELEVE - ENDURECIMENTO DE SEGURANÇA DO BANCO
-- Execute TODO este script de uma vez no SQL Editor do Lovable Cloud / Supabase.
-- Idempotente: seguro para executar novamente.
--
-- O que faz:
--   1. Garante RLS ligado em todas as tabelas do schema public.
--   2. Tira do visitante anônimo (sem login) o acesso a tudo, exceto o que as
--      páginas públicas realmente usam (Roleta Live/Tablet, link de autorização
--      de captação e link de assinatura do corretor).
--   3. Impede que funções e tabelas novas nasçam abertas ao anônimo.
--   4. Torna privados os buckets de documentos e assinaturas.
--
-- O sistema já entrega arquivos por URL assinada, então os buckets privados
-- não afetam o uso normal.

-- ---------------------------------------------------------------------------
-- 1) RLS em todas as tabelas
-- ---------------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.relname);
    RAISE NOTICE 'RLS ligado em public.%', r.relname;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2) Visitante anônimo: tabelas
--    Mantém SELECT apenas nas tabelas das páginas públicas da roleta.
--    "brokers" não é tocada: a política do check-in do tablet consulta essa tabela.
-- ---------------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND c.relname NOT IN ('attendance_live_snapshot', 'attendance_checkin_snapshot', 'brokers')
  LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', r.relname);
  END LOOP;
END $$;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;

DO $$
BEGIN
  IF to_regclass('public.attendance_live_snapshot') IS NOT NULL THEN
    GRANT SELECT ON public.attendance_live_snapshot TO anon;
  END IF;
  IF to_regclass('public.attendance_checkin_snapshot') IS NOT NULL THEN
    GRANT SELECT ON public.attendance_checkin_snapshot TO anon;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3) Visitante anônimo: funções
--    Lista permitida = o que as páginas públicas chamam.
--    Todas as demais perdem EXECUTE para anon/PUBLIC e continuam liberadas
--    para usuários logados (authenticated) e para o servidor (service_role).
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  allowed text[] := ARRAY[
    'update_attendance_status_kiosk',
    'checkin_attendance_kiosk',
    'get_public_capture_authorization_link',
    'submit_capture_authorization',
    'broker_signature_upload_allowed',
    'get_public_broker_signature_link',
    'submit_broker_signature_link',
    'get_public_meeting_agenda',
    'toggle_public_meeting_agenda_item'
  ];
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f' AND NOT (p.proname = ANY (allowed))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    IF r.proname LIKE 'backup\_%' THEN
      -- funções do backup: somente a chave de serviço (nunca usuários logados)
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 4) Padrões para objetos criados no futuro (não nascem abertos ao anônimo)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, PUBLIC;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Sem permissão para alterar privilégios padrão; ignorado.';
END $$;

-- ---------------------------------------------------------------------------
-- 5) Buckets privados
-- ---------------------------------------------------------------------------
UPDATE storage.buckets
SET public = false
WHERE id IN ('eleve-documents', 'broker-authorization-signatures', 'capture-authorizations', 'sale-contracts')
  AND public IS TRUE;

-- Confira o resultado rodando o AUDIT_SECURITY_READONLY.sql.
