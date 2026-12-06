-- Mantém a consulta da Captação Ativa dentro do limite da API.
-- Pode ser executada diretamente em um projeto já reparado: é idempotente.

-- A política não depende de dados da linha; o subselect evita repetir a
-- verificação de permissão para cada imóvel retornado pela busca.
DROP POLICY IF EXISTS city_property_registry_read ON public.city_property_registry;
CREATE POLICY city_property_registry_read ON public.city_property_registry
  FOR SELECT TO authenticated
  USING ((SELECT public.has_page_access('captures', false)));

-- Suporta a busca KNN por similaridade sem varrer a base inteira.
CREATE INDEX IF NOT EXISTS city_property_registry_street_normalized_gist_idx
  ON public.city_property_registry
  USING gist (logradouro_busca_normalizado extensions.gist_trgm_ops);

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
  nearest_candidates AS (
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
      i.neighborhood AS search_neighborhood
    FROM search_input AS i
    CROSS JOIN LATERAL (
      SELECT registry.*
      FROM public.city_property_registry AS registry
      WHERE registry.logradouro_busca_normalizado <> ''
      ORDER BY registry.logradouro_busca_normalizado <-> i.street
      LIMIT 250
    ) AS c
    WHERE i.street <> '' AND i.number <> ''
  ),
  candidate_scores AS (
    SELECT
      c.*,
      extensions.similarity(c.logradouro_busca_normalizado, c.search_street)::numeric AS similarity_score,
      CASE
        WHEN c.numero_busca_digitos = '' THEN NULL::numeric
        ELSE abs(c.numero_busca_digitos::numeric - c.search_number::numeric)
      END AS number_distance
    FROM nearest_candidates AS c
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
    WHERE s.logradouro_busca_normalizado = s.search_street
       OR s.similarity_score >= 0.24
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

DO $g$ BEGIN IF to_regprocedure('public.search_city_property_candidates(text, text, text, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.search_city_property_candidates(text, text, text, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.search_city_property_candidates(text, text, text, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.search_city_property_candidates(text, text, text, integer) TO authenticated'; END IF; END $g$;

NOTIFY pgrst, 'reload schema';
