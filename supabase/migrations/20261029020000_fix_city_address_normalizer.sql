-- Corrige a normalização de abreviações no Supabase e atualiza somente colunas auxiliares.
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
  punctuation_normalized AS (
    SELECT regexp_replace(address, '[[:punct:]]+', ' ', 'g') AS address
    FROM folded
  ),
  collapsed AS (
    SELECT regexp_replace(address, '[[:space:]]+', ' ', 'g') AS address
    FROM punctuation_normalized
  ),
  padded AS (
    SELECT ' ' || btrim(address) || ' ' AS address
    FROM collapsed
  ),
  expanded AS (
    SELECT replace(
      replace(
        replace(
          replace(
            replace(
              replace(address, ' p praia ', ' praia '),
              ' av ', ' avenida '
            ),
            ' r ', ' rua '
          ),
          ' jd ', ' jardim '
        ),
        ' p ', ' praia '
      ),
      ' rec ', ' recanto '
    ) AS address
    FROM padded
  ),
  final AS (
    SELECT regexp_replace(address, '[[:space:]]+', ' ', 'g') AS address
    FROM expanded
  )
  SELECT btrim(address)
  FROM final;
$$;

UPDATE public.city_property_registry
SET logradouro_busca_normalizado = public.normalize_city_address(
      concat_ws(' ', nullif(tipo_logradouro, ''), nullif(logradouro, ''))
    ),
    numero_busca_digitos = regexp_replace(coalesce(numero, ''), '[^0-9]', '', 'g'),
    bairro_busca_normalizado = public.normalize_city_address(bairro)
WHERE logradouro_busca_normalizado IS DISTINCT FROM public.normalize_city_address(
        concat_ws(' ', nullif(tipo_logradouro, ''), nullif(logradouro, ''))
      )
   OR numero_busca_digitos IS DISTINCT FROM regexp_replace(coalesce(numero, ''), '[^0-9]', '', 'g')
   OR bairro_busca_normalizado IS DISTINCT FROM public.normalize_city_address(bairro);
