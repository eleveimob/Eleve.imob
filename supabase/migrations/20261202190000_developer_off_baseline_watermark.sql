-- Modo desenvolvedor desligado = conta de corretor comum. A lista de páginas do corretor estava sem a Marca d'água,
-- que todo corretor recebe; por isso ela sumia do menu dessa conta.
CREATE OR REPLACE FUNCTION public.developer_off_baseline(_page_key text, _manage boolean DEFAULT false)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE WHEN _manage THEN _page_key = ANY (ARRAY['captures','property_description','proposals','sales','watermark'])
    ELSE _page_key = ANY (ARRAY['attendance','captures','dashboard','documents','financial','goals','opportunities','property_description','property_search','proposals','sales','sales_results',
                                'leads','rentals','certificates','active_capture','esign','whatsapp','market','history','watermark']) END
$$;
