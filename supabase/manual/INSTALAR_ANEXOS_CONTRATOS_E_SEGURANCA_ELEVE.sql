-- ELEVE — instalador RESTRITO, para o BANCO ATIVO DO LOVABLE CLOUD.
-- NAO executar as migracoes antigas em lote. NAO executar no projeto Supabase
-- externo enquanto o app ainda estiver utilizando o banco do Lovable Cloud.
-- Executar somente por administrador de banco autorizado, apos revisar backups.
-- As regras abaixo nao concedem privilegios administrativos a novos usuarios.
BEGIN;

-- Evita alteracoes concorrentes em uma base ja em uso, sem conhecer seus usuarios.
DO $safe$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users LIMIT 1) THEN
    RAISE EXCEPTION 'Revisar administradores e perfis existentes antes de instalar em banco com usuarios.';
  END IF;
END
$safe$;

-- Trava o antigo cadastro: deixa de transformar um e-mail herdado em gestor.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $body$
BEGIN
  INSERT INTO public.profiles
    (id, full_name, email, approved, access_status, assigned_role, broker_id)
  VALUES
    (NEW.id, NEW.raw_user_meta_data ->> 'full_name', NEW.email,
     false, 'pending', NULL, NULL)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'viewer'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;
  RETURN NEW;
END
$body$;

-- Administracao exige papel registrado e perfil aprovado; nao compara e-mail.
CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $body$
  SELECT COALESCE(
    _user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      INNER JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.user_id = _user_id
        AND ur.role = 'admin'::public.app_role
        AND p.approved IS TRUE
        AND p.access_status = 'approved'
    ), false);
$body$;

REVOKE EXECUTE ON FUNCTION public.is_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin(uuid) TO authenticated, service_role;

-- Colunas que o formulario ja envia ao gravar os anexos.
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS contract_path text;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS contract_name text;

-- Armazenamento PRIVADO. Nenhuma URL publica para documentos de clientes.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'sale-contracts', 'sale-contracts', false, 26214400,
  ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg', 'image/png', 'image/webp'
  ]::text[]
)
ON CONFLICT (id) DO NOTHING;

-- Somente funcionarios aprovados acessam contratos que eles proprios enviaram.
-- O administrador validado pelo banco pode acessar os documentos da equipe.
DROP POLICY IF EXISTS "eleve_sale_contracts_read" ON storage.objects;
CREATE POLICY "eleve_sale_contracts_read" ON storage.objects
FOR SELECT TO authenticated USING (
  bucket_id = 'sale-contracts'
  AND (
    (
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.approved IS TRUE AND p.access_status = 'approved'
      )
    ) OR (SELECT public.is_admin())
  )
);

DROP POLICY IF EXISTS "eleve_sale_contracts_insert" ON storage.objects;
CREATE POLICY "eleve_sale_contracts_insert" ON storage.objects
FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'sale-contracts'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.approved IS TRUE AND p.access_status = 'approved'
  )
);

DROP POLICY IF EXISTS "eleve_sale_contracts_remove" ON storage.objects;
CREATE POLICY "eleve_sale_contracts_remove" ON storage.objects
FOR DELETE TO authenticated USING (
  bucket_id = 'sale-contracts'
  AND (
    (
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.approved IS TRUE AND p.access_status = 'approved'
      )
    ) OR (SELECT public.is_admin())
  )
);
COMMIT;

-- CONFIRMACOES MANUAIS APOS APLICAR:
-- SELECT id, name, public FROM storage.buckets WHERE id='sale-contracts';
-- SELECT column_name FROM information_schema.columns
--   WHERE table_schema='public' AND table_name='sales'
--     AND column_name IN ('contract_path','contract_name');
-- SELECT policyname, cmd FROM pg_policies
--   WHERE schemaname='storage' AND tablename='objects'
--     AND policyname LIKE 'eleve_sale_contracts_%';
-- SELECT pg_get_functiondef('public.handle_new_user()'::regprocedure);
--
-- PARA LIBERAR A CONTA ADMINISTRADORA: primeiro confirmar email do usuario,
-- identidade do proprietario e aprovacao explicita. So depois atribuir papel
-- admin em public.user_roles e approved=true/access_status='approved' em profiles.
-- Nunca promover automaticamente um usuario com base apenas no seu e-mail.
