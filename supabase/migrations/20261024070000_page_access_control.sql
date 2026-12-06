-- Centralized, manager-controlled page permissions.
CREATE TABLE IF NOT EXISTS public.user_page_permissions (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  page_key text NOT NULL,
  can_manage boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, page_key),
  CONSTRAINT user_page_permissions_page_key_check CHECK (page_key IN (
    'dashboard', 'attendance', 'sales', 'proposals', 'captures', 'opportunities',
    'property_search', 'property_description', 'contracts', 'documents', 'institutional',
    'useful_links', 'watermark', 'goals', 'sales_results', 'financial', 'brokers', 'backups'
  ))
);

ALTER TABLE public.user_page_permissions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "page permissions own read" ON public.user_page_permissions;
DROP POLICY IF EXISTS "page permissions manager all" ON public.user_page_permissions;
CREATE POLICY "page permissions own read" ON public.user_page_permissions
FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "page permissions manager all" ON public.user_page_permissions
FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.has_page_access(
  _page_key text,
  _require_manage boolean DEFAULT false,
  _user_id uuid DEFAULT auth.uid()
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin(_user_id)
    OR EXISTS (
      SELECT 1 FROM public.user_page_permissions permission
      WHERE permission.user_id = _user_id
        AND permission.page_key = _page_key
        AND (NOT _require_manage OR permission.can_manage)
    );
$$;

CREATE OR REPLACE FUNCTION public.my_page_permissions()
RETURNS TABLE(page_key text, can_manage boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT permission.page_key, permission.can_manage
  FROM public.user_page_permissions permission
  WHERE permission.user_id = auth.uid()
  ORDER BY permission.page_key;
$$;

CREATE OR REPLACE FUNCTION public.replace_user_page_permissions(
  _target_user_id uuid,
  _permissions jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente o gestor pode alterar permissões de acesso.';
  END IF;
  IF _target_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _target_user_id) THEN
    RAISE EXCEPTION 'Conta não encontrada.';
  END IF;
  IF jsonb_typeof(coalesce(_permissions, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Formato de permissões inválido.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(coalesce(_permissions, '[]'::jsonb)) item
    WHERE item->>'page_key' NOT IN (
      'dashboard', 'attendance', 'sales', 'proposals', 'captures', 'opportunities',
      'property_search', 'property_description', 'contracts', 'documents', 'institutional',
      'useful_links', 'watermark', 'goals', 'sales_results', 'financial', 'brokers', 'backups'
    )
    OR jsonb_typeof(item->'can_manage') <> 'boolean'
  ) THEN
    RAISE EXCEPTION 'Uma ou mais permissões são inválidas.';
  END IF;

  DELETE FROM public.user_page_permissions WHERE user_id = _target_user_id;
  INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT _target_user_id, item->>'page_key', (item->>'can_manage')::boolean
  FROM jsonb_array_elements(coalesce(_permissions, '[]'::jsonb)) item
  ON CONFLICT (user_id, page_key) DO UPDATE
  SET can_manage = EXCLUDED.can_manage, updated_at = now();
END;
$$;

GRANT SELECT ON public.user_page_permissions TO authenticated;
DO $g$ BEGIN IF to_regprocedure('public.has_page_access(text, boolean, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.has_page_access(text, boolean, uuid) TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.my_page_permissions()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.my_page_permissions() TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.replace_user_page_permissions(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.replace_user_page_permissions(uuid, jsonb) TO authenticated'; END IF; END $g$;

-- Sales retain row ownership, and now also require explicit page authorization.
DROP POLICY IF EXISTS "eleve_broker_own_sales_read" ON public.sales;
DROP POLICY IF EXISTS "eleve_broker_sales_read" ON public.sales;
DROP POLICY IF EXISTS "eleve_broker_sales_insert" ON public.sales;
DROP POLICY IF EXISTS "eleve_broker_sales_update" ON public.sales;

CREATE POLICY "eleve_broker_sales_read" ON public.sales
FOR SELECT TO authenticated
USING (
  public.has_page_access('sales', false)
  AND (broker_id = public.current_broker_id() OR fifty_broker_id = public.current_broker_id())
);

CREATE POLICY "eleve_broker_sales_insert" ON public.sales
FOR INSERT TO authenticated
WITH CHECK (
  public.has_page_access('sales', true)
  AND broker_id = public.current_broker_id()
  AND status::text = 'pending_signature'
  AND coalesce(is_fifty, false) = false
  AND fifty_broker_id IS NULL
);

CREATE POLICY "eleve_broker_sales_update" ON public.sales
FOR UPDATE TO authenticated
USING (
  public.has_page_access('sales', true)
  AND broker_id = public.current_broker_id()
  AND status::text = 'pending_signature'
)
WITH CHECK (
  public.has_page_access('sales', true)
  AND broker_id = public.current_broker_id()
  AND status::text = 'pending_signature'
  AND coalesce(is_fifty, false) = false
  AND fifty_broker_id IS NULL
);