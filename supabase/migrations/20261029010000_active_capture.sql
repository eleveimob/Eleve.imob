-- Captação Ativa: migração aditiva; campos originais permanecem intactos.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

ALTER TABLE public.city_property_registry
  ADD COLUMN IF NOT EXISTS inscricao_codigo text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS logradouro_busca_normalizado text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS numero_busca_digitos text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bairro_busca_normalizado text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.normalize_city_address(input_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_catalog
AS $$
  WITH folded AS (
    SELECT translate(
      lower(coalesce(input_value, '')),
      'áàâãäèéêëìíîïòóôõöùúûüçñ',
      'aaaaaeeeeiiiiooooouuuucn'
    ) AS address
  ),
  slash_abbreviation AS (
    SELECT regexp_replace(
      address,
      '\mp\M[[:space:]]*/[[:space:]]*\mpraia\M',
      'praia',
      'g'
    ) AS address
    FROM folded
  ),
  punctuation_normalized AS (
    SELECT regexp_replace(address, '[[:punct:]]+', ' ', 'g') AS address
    FROM slash_abbreviation
  ),
  expanded_avenida AS (
    SELECT regexp_replace(address, '\mav\M', 'avenida', 'g') AS address
    FROM punctuation_normalized
  ),
  expanded_rua AS (
    SELECT regexp_replace(address, '\mr\M', 'rua', 'g') AS address
    FROM expanded_avenida
  ),
  expanded_jardim AS (
    SELECT regexp_replace(address, '\mjd\M', 'jardim', 'g') AS address
    FROM expanded_rua
  ),
  expanded_p AS (
    SELECT regexp_replace(address, '\mp\M', 'praia', 'g') AS address
    FROM expanded_jardim
  ),
  expanded_praia AS (
    SELECT regexp_replace(address, '\mpraia\M', 'praia', 'g') AS address
    FROM expanded_p
  ),
  expanded_rec AS (
    SELECT regexp_replace(address, '\mrec\M', 'recanto', 'g') AS address
    FROM expanded_praia
  ),
  expanded_recanto AS (
    SELECT regexp_replace(address, '\mrecanto\M', 'recanto', 'g') AS address
    FROM expanded_rec
  ),
  collapsed AS (
    SELECT regexp_replace(address, '[[:space:]]+', ' ', 'g') AS address
    FROM expanded_recanto
  )
  SELECT btrim(address)
  FROM collapsed;
$$;

UPDATE public.city_property_registry
SET logradouro_busca_normalizado = public.normalize_city_address(concat_ws(' ', nullif(tipo_logradouro, ''), nullif(logradouro, ''))),
    numero_busca_digitos = regexp_replace(coalesce(numero, ''), '[^0-9]', '', 'g'),
    bairro_busca_normalizado = public.normalize_city_address(bairro)
WHERE logradouro_busca_normalizado = ''
   OR numero_busca_digitos = ''
   OR bairro_busca_normalizado = '';

CREATE INDEX IF NOT EXISTS city_property_registry_street_normalized_trgm_idx
  ON public.city_property_registry USING gin (logradouro_busca_normalizado extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS city_property_registry_neighborhood_normalized_idx
  ON public.city_property_registry (bairro_busca_normalizado);
CREATE INDEX IF NOT EXISTS city_property_registry_number_normalized_idx
  ON public.city_property_registry (numero_busca_digitos);

CREATE OR REPLACE FUNCTION public.search_city_property_candidates(
  p_logradouro text,
  p_numero text,
  p_bairro text DEFAULT NULL,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  inscricao text,
  tipo_logradouro text,
  logradouro text,
  numero text,
  complemento text,
  bairro text,
  inscricao_codigo text,
  logradouro_busca_normalizado text,
  numero_busca_digitos text,
  similarity_score numeric,
  number_distance numeric,
  confidence text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions, pg_catalog
AS $$
  WITH search_input AS (
    SELECT
      public.normalize_city_address(p_logradouro) AS street,
      regexp_replace(coalesce(p_numero, ''), '[^0-9]', '', 'g') AS number,
      public.normalize_city_address(p_bairro) AS neighborhood
  ),
  candidate_scores AS (
    SELECT
      c.inscricao,
      c.tipo_logradouro,
      c.logradouro,
      c.numero,
      c.complemento,
      c.bairro,
      c.bairro_busca_normalizado,
      c.inscricao_codigo,
      c.logradouro_busca_normalizado,
      c.numero_busca_digitos,
      i.street AS search_street,
      i.number AS search_number,
      i.neighborhood AS search_neighborhood,
      extensions.similarity(c.logradouro_busca_normalizado, i.street)::numeric AS similarity_score,
      CASE
        WHEN c.numero_busca_digitos = '' THEN NULL::numeric
        ELSE abs(c.numero_busca_digitos::numeric - i.number::numeric)
      END AS number_distance
    FROM public.city_property_registry AS c
    CROSS JOIN search_input AS i
    WHERE i.street <> ''
      AND i.number <> ''
      AND c.logradouro_busca_normalizado <> ''
      AND (
        c.logradouro_busca_normalizado = i.street
        OR c.logradouro_busca_normalizado % i.street
        OR extensions.similarity(c.logradouro_busca_normalizado, i.street) >= 0.24
      )
  ),
  candidate_confidence AS (
    SELECT
      s.*,
      CASE
        WHEN s.logradouro_busca_normalizado = s.search_street AND s.numero_busca_digitos = s.search_number THEN 'alta'
        WHEN s.similarity_score >= 0.80 AND s.numero_busca_digitos = s.search_number THEN 'alta'
        WHEN s.similarity_score >= 0.45
          AND (s.numero_busca_digitos = s.search_number
            OR (s.numero_busca_digitos <> '' AND s.number_distance <= 5)) THEN 'media'
        ELSE 'baixa'
      END AS confidence
    FROM candidate_scores AS s
  )
  SELECT
    c.inscricao,
    c.tipo_logradouro,
    c.logradouro,
    c.numero,
    c.complemento,
    c.bairro,
    c.inscricao_codigo,
    c.logradouro_busca_normalizado,
    c.numero_busca_digitos,
    c.similarity_score,
    c.number_distance,
    c.confidence
  FROM candidate_confidence AS c
  ORDER BY
    (c.logradouro_busca_normalizado = c.search_street AND c.numero_busca_digitos = c.search_number) DESC,
    c.similarity_score DESC,
    c.number_distance ASC NULLS LAST,
    (c.search_neighborhood <> '' AND c.bairro_busca_normalizado = c.search_neighborhood) DESC,
    c.inscricao
  LIMIT greatest(1, least(coalesce(p_limit, 25), 50));
$$;

DO $g$ BEGIN IF to_regprocedure('public.normalize_city_address(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.normalize_city_address(text) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.normalize_city_address(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.normalize_city_address(text) TO authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.search_city_property_candidates(text, text, text, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.search_city_property_candidates(text, text, text, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.search_city_property_candidates(text, text, text, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.search_city_property_candidates(text, text, text, integer) TO authenticated'; END IF; END $g$;

CREATE TABLE IF NOT EXISTS public.active_capture_prospects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  inscricao text NOT NULL REFERENCES public.city_property_registry(inscricao),
  owner_name text,
  matricula text,
  venal_value numeric(14,2),
  itbi_value numeric(14,2),
  status text NOT NULL DEFAULT 'a_contatar' CHECK (status IN ('a_contatar', 'contatado', 'sem_interesse', 'captado')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (created_by, inscricao)
);

ALTER TABLE public.active_capture_prospects
  ADD COLUMN IF NOT EXISTS property_area_m2 numeric(12,2)
  CHECK (property_area_m2 IS NULL OR property_area_m2 >= 0);

CREATE TABLE IF NOT EXISTS public.active_capture_query_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  inscricao text NOT NULL REFERENCES public.city_property_registry(inscricao),
  portal text NOT NULL CHECK (portal IN ('venal', 'itbi')),
  queried_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS active_capture_prospects_owner_updated_idx
  ON public.active_capture_prospects (created_by, updated_at DESC);
CREATE INDEX IF NOT EXISTS active_capture_query_log_owner_time_idx
  ON public.active_capture_query_log (user_id, queried_at DESC);

ALTER TABLE public.active_capture_prospects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.active_capture_query_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.active_capture_prospects FROM PUBLIC, anon;
REVOKE ALL ON public.active_capture_query_log FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.active_capture_prospects TO authenticated;
GRANT SELECT, INSERT ON public.active_capture_query_log TO authenticated;

DROP POLICY IF EXISTS active_capture_prospects_select_own ON public.active_capture_prospects;
CREATE POLICY active_capture_prospects_select_own ON public.active_capture_prospects
  FOR SELECT TO authenticated
  USING (created_by = auth.uid() AND public.has_page_access('captures', false));
DROP POLICY IF EXISTS active_capture_prospects_insert_own ON public.active_capture_prospects;
CREATE POLICY active_capture_prospects_insert_own ON public.active_capture_prospects
  FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid() AND public.has_page_access('captures', false));
DROP POLICY IF EXISTS active_capture_prospects_update_own ON public.active_capture_prospects;
CREATE POLICY active_capture_prospects_update_own ON public.active_capture_prospects
  FOR UPDATE TO authenticated
  USING (created_by = auth.uid() AND public.has_page_access('captures', false))
  WITH CHECK (created_by = auth.uid() AND public.has_page_access('captures', false));

DROP POLICY IF EXISTS active_capture_query_log_select_own ON public.active_capture_query_log;
CREATE POLICY active_capture_query_log_select_own ON public.active_capture_query_log
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.has_page_access('captures', false));
DROP POLICY IF EXISTS active_capture_query_log_insert_own ON public.active_capture_query_log;
CREATE POLICY active_capture_query_log_insert_own ON public.active_capture_query_log
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.has_page_access('captures', false));
