-- Correções da revisão adversarial (18/11/2026).
-- 1) Código do imóvel: a normalização deixava passar variações ('AP 3-02' virava AP32; caracteres de largura total e letras parecidas do alfabeto cirílico sumiam).
--    Agora: NFKC, acentos, letras cirílicas parecidas, depois só letras e números; zeros à esquerda saem de cada bloco numérico já sem pontuação.
-- 2) A conta de desenvolvedor DESLIGADA não pode ver o uso do sistema de todos (usage_overview / usage_user_detail).

CREATE OR REPLACE FUNCTION public.normalize_property_code(_code text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO '' AS $$
  SELECT nullif(
    regexp_replace(
      regexp_replace(
        upper(translate(normalize(coalesce(_code, ''), NFKC), 'ÁÀÃÂÄÉÈÊËÍÌÎÏÓÒÕÔÖÚÙÛÜÇáàãâäéèêëíìîïóòõôöúùûüçАВЕКМНОРСТХавекмнорстх', 'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuucABEKMHOPCTXabekmhopctx')),
        '[^A-Z0-9]', '', 'g'),
      '(^|[A-Z])0+([0-9])', '\1\2', 'g'),
    '')
$$;

REINDEX INDEX public.sales_property_key_active_idx;
REINDEX INDEX public.property_captures_property_key_active_idx;

CREATE OR REPLACE FUNCTION public.can_view_usage()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce(public.is_admin(), false) OR public.is_developer_mode();
$$;
