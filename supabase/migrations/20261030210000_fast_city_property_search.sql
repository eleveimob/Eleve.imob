-- Captação Ativa: a busca de inscrição imobiliária estourava o tempo (erro 57014) porque calculava a semelhança do nome da
-- rua em cada um dos ~84 mil imóveis. Agora a busca compara só com os nomes de rua distintos (~2 mil), escolhe as ruas
-- mais parecidas (inclusive nome parcial: "inacio batista" acha "avenida inacio batista de faria") e só então lê os
-- imóveis dessas ruas pelo índice. Mesma assinatura e mesmo formato de resposta. Idempotente.

CREATE INDEX IF NOT EXISTS city_property_registry_street_btree_idx ON public.city_property_registry (logradouro_busca_normalizado, numero_busca_digitos);
-- O índice GiST de trigramas (redundante com o GIN) era escolhido para a igualdade e deixava a leitura 20x mais lenta.
DROP INDEX IF EXISTS public.city_property_registry_street_normalized_gist_idx;



-- Lista fixa dos nomes de rua (atualizada sozinha quando o cadastro municipal muda): a busca nem precisa varrer os imóveis.
CREATE TABLE IF NOT EXISTS public.city_property_streets (name text PRIMARY KEY);
ALTER TABLE public.city_property_streets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.city_property_streets FROM anon;
GRANT SELECT ON public.city_property_streets TO authenticated;
DROP POLICY IF EXISTS city_property_streets_read ON public.city_property_streets;
CREATE POLICY city_property_streets_read ON public.city_property_streets FOR SELECT TO authenticated USING (true);
INSERT INTO public.city_property_streets (name)
  SELECT DISTINCT logradouro_busca_normalizado FROM public.city_property_registry WHERE logradouro_busca_normalizado <> ''
  ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.refresh_city_property_streets() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.city_property_streets s WHERE NOT EXISTS (SELECT 1 FROM public.city_property_registry r WHERE r.logradouro_busca_normalizado = s.name);
  INSERT INTO public.city_property_streets (name)
    SELECT DISTINCT logradouro_busca_normalizado FROM public.city_property_registry WHERE logradouro_busca_normalizado <> ''
    ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS refresh_city_property_streets ON public.city_property_registry;
CREATE TRIGGER refresh_city_property_streets AFTER INSERT OR UPDATE OF logradouro_busca_normalizado OR DELETE ON public.city_property_registry
  FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_city_property_streets();

CREATE OR REPLACE FUNCTION public.search_city_property_candidates(p_logradouro text, p_numero text, p_bairro text DEFAULT NULL::text, p_limit integer DEFAULT 25)
RETURNS TABLE(inscricao text, tipo_logradouro text, logradouro text, numero text, complemento text, bairro text, inscricao_codigo text, logradouro_busca_normalizado text, numero_busca_digitos text, similarity_score numeric, number_distance numeric, confidence text)
LANGUAGE sql STABLE
SET search_path TO 'public', 'extensions', 'pg_catalog'
AS $function$
  WITH search_input AS (
    SELECT
      public.normalize_city_address(p_logradouro) AS street,
      regexp_replace(coalesce(p_numero, ''), '[^0-9]', '', 'g') AS number,
      public.normalize_city_address(p_bairro) AS neighborhood
  ),
  streets AS (
    SELECT name FROM public.city_property_streets
  ),
  street_scores AS (
    SELECT s.name,
           greatest(extensions.similarity(s.name, i.street), extensions.word_similarity(i.street, s.name) * 0.97)::numeric AS score
    FROM streets AS s CROSS JOIN search_input AS i
    WHERE i.street <> '' AND i.number <> ''
  ),
  best_streets AS (
    SELECT name, score FROM street_scores WHERE score >= 0.3 ORDER BY score DESC LIMIT 8
  ),
  candidate_scores AS (
    SELECT
      c.inscricao, c.tipo_logradouro, c.logradouro, c.numero, c.complemento, c.bairro, c.bairro_busca_normalizado,
      c.inscricao_codigo, c.logradouro_busca_normalizado, c.numero_busca_digitos,
      i.street AS search_street, i.number AS search_number, i.neighborhood AS search_neighborhood,
      b.score AS similarity_score,
      CASE WHEN c.numero_busca_digitos = '' THEN NULL::numeric ELSE abs(c.numero_busca_digitos::numeric - i.number::numeric) END AS number_distance
    FROM best_streets AS b
    JOIN public.city_property_registry AS c ON c.logradouro_busca_normalizado = b.name
    CROSS JOIN search_input AS i
  ),
  candidate_confidence AS (
    SELECT s.*,
      CASE
        WHEN s.logradouro_busca_normalizado = s.search_street AND s.numero_busca_digitos = s.search_number THEN 'alta'
        WHEN s.similarity_score >= 0.80 AND s.numero_busca_digitos = s.search_number THEN 'alta'
        WHEN s.similarity_score >= 0.45 AND (s.numero_busca_digitos = s.search_number OR (s.numero_busca_digitos <> '' AND s.number_distance <= 5)) THEN 'media'
        ELSE 'baixa'
      END AS confidence
    FROM candidate_scores AS s
  )
  SELECT c.inscricao, c.tipo_logradouro, c.logradouro, c.numero, c.complemento, c.bairro, c.inscricao_codigo,
         c.logradouro_busca_normalizado, c.numero_busca_digitos, c.similarity_score, c.number_distance, c.confidence
  FROM candidate_confidence AS c
  ORDER BY
    (c.logradouro_busca_normalizado = c.search_street AND c.numero_busca_digitos = c.search_number) DESC,
    c.similarity_score DESC,
    c.number_distance ASC NULLS LAST,
    (c.search_neighborhood <> '' AND c.bairro_busca_normalizado = c.search_neighborhood) DESC,
    c.inscricao
  LIMIT greatest(1, least(coalesce(p_limit, 25), 50));
$function$;
