-- =====================================================================
-- ELEVE · SQL completo desta rodada (pode rodar mais de uma vez sem problema)
--  1) Cadastro de propostas, Links úteis e avisos de venda em tempo real
--  2) Smart scan: anexos em Word (.docx) para contratos e propostas
--  3) Datas de "hoje" no horário de Brasília (roleta após as 21h)
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- ---------- 1) Propostas, Links úteis e tempo real ----------
-- ELEVE - PROPOSTAS, LINKS ÚTEIS E AVISOS EM TEMPO REAL
-- Execute TODO este script no SQL Editor do Lovable Cloud. Idempotente: seguro para rodar de novo.

-- PROPOSTAS DE COMPRA, LINKS ÚTEIS E AVISOS EM TEMPO REAL DE VENDAS

-- =========================================================
-- 1. CADASTRO DE PROPOSTAS
-- =========================================================

CREATE TABLE IF NOT EXISTS public.purchase_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id uuid NOT NULL REFERENCES public.brokers(id) ON DELETE RESTRICT,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  property_code text CHECK (property_code IS NULL OR char_length(property_code) <= 40),
  property_address text CHECK (property_address IS NULL OR char_length(property_address) <= 400),
  buyer_name text CHECK (buyer_name IS NULL OR char_length(buyer_name) <= 300),
  seller_name text CHECK (seller_name IS NULL OR char_length(seller_name) <= 300),
  asking_value numeric(14,2) CHECK (asking_value IS NULL OR asking_value >= 0),
  offered_value numeric(14,2) CHECK (offered_value IS NULL OR offered_value >= 0),
  down_payment numeric(14,2) CHECK (down_payment IS NULL OR down_payment >= 0),
  payment_terms text CHECK (payment_terms IS NULL OR char_length(payment_terms) <= 2000),
  proposal_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date),
  valid_until date,
  status text NOT NULL DEFAULT 'formalizada' CHECK (status IN ('formalizada', 'aceita', 'em_tratativa', 'caida')),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  attachment_path text,
  attachment_name text,
  sale_id uuid REFERENCES public.sales(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS purchase_proposals_date_idx ON public.purchase_proposals (proposal_date DESC);
CREATE INDEX IF NOT EXISTS purchase_proposals_broker_idx ON public.purchase_proposals (broker_id, proposal_date DESC);

DROP TRIGGER IF EXISTS purchase_proposals_touch ON public.purchase_proposals;
CREATE TRIGGER purchase_proposals_touch BEFORE UPDATE ON public.purchase_proposals
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.purchase_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.purchase_proposals FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchase_proposals TO authenticated;
GRANT ALL ON public.purchase_proposals TO service_role;

DROP POLICY IF EXISTS "proposals read own or manager" ON public.purchase_proposals;
CREATE POLICY "proposals read own or manager" ON public.purchase_proposals
FOR SELECT TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id());

DROP POLICY IF EXISTS "proposals insert own or manager" ON public.purchase_proposals;
CREATE POLICY "proposals insert own or manager" ON public.purchase_proposals
FOR INSERT TO authenticated
WITH CHECK (public.is_admin() OR (public.current_broker_id() IS NOT NULL AND broker_id = public.current_broker_id()));

DROP POLICY IF EXISTS "proposals update own or manager" ON public.purchase_proposals;
CREATE POLICY "proposals update own or manager" ON public.purchase_proposals
FOR UPDATE TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id())
WITH CHECK (public.is_admin() OR broker_id = public.current_broker_id());

DROP POLICY IF EXISTS "proposals delete own or manager" ON public.purchase_proposals;
CREATE POLICY "proposals delete own or manager" ON public.purchase_proposals
FOR DELETE TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id());

-- Arquivo da proposta (privado). Caminho: <id do usuário>/<id da proposta>/<nome>
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('proposal-files', 'proposal-files', false, 26214400, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "proposal files insert own folder" ON storage.objects;
CREATE POLICY "proposal files insert own folder" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'proposal-files' AND (public.is_admin() OR (storage.foldername(name))[1] = auth.uid()::text));

DROP POLICY IF EXISTS "proposal files read" ON storage.objects;
CREATE POLICY "proposal files read" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'proposal-files'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = auth.uid()::text
    OR EXISTS (SELECT 1 FROM public.purchase_proposals p WHERE p.attachment_path = storage.objects.name)
  )
);

DROP POLICY IF EXISTS "proposal files delete" ON storage.objects;
CREATE POLICY "proposal files delete" ON storage.objects
FOR DELETE TO authenticated
USING (bucket_id = 'proposal-files' AND (public.is_admin() OR (storage.foldername(name))[1] = auth.uid()::text));

-- =========================================================
-- 2. LINKS ÚTEIS
-- =========================================================

CREATE TABLE IF NOT EXISTS public.useful_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description text CHECK (description IS NULL OR char_length(description) <= 300),
  url text NOT NULL CHECK (url ~* '^https?://' AND char_length(url) <= 600),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS useful_links_touch ON public.useful_links;
CREATE TRIGGER useful_links_touch BEFORE UPDATE ON public.useful_links
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.useful_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.useful_links FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.useful_links TO authenticated;
GRANT ALL ON public.useful_links TO service_role;

DROP POLICY IF EXISTS "links read team" ON public.useful_links;
CREATE POLICY "links read team" ON public.useful_links
FOR SELECT TO authenticated
USING (public.is_admin() OR public.current_broker_id() IS NOT NULL);

DROP POLICY IF EXISTS "links manager write" ON public.useful_links;
CREATE POLICY "links manager write" ON public.useful_links
FOR ALL TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());

INSERT INTO public.useful_links (title, description, url, position)
SELECT v.title, v.description, v.url, v.position
FROM (VALUES
  ('Tabelionato de Notas de Caraguatatuba', 'Tabela de preços de escrituras e atos notariais', 'https://www.tabeliaocaragua.com.br/cartorio/tn/tn-tabela-precos', 1),
  ('ITBI – Prefeitura de Caraguatatuba', 'Emissão e consulta do ITBI', 'https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov/arrecadacao/itbi/itbi_login.php', 2),
  ('Certidão de Valor Venal', 'Prefeitura de Caraguatatuba', 'https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov/arrecadacao/baw/certidaoValorVenal.php', 3),
  ('2ª via de IPTU e tributos', 'Prefeitura de Caraguatatuba', 'https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov/arrecadacao/2via/index.php', 4),
  ('Certidão de Débitos Imobiliários', 'Prefeitura de Caraguatatuba', 'https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov/arrecadacao/baw/certidao.php', 5),
  ('EDP – Troca de titularidade', 'Energia elétrica: transferência de titularidade', 'https://www.edponline.com.br/servicos-externos/troca-de-titularidade', 6),
  ('Sabesp – Agência Virtual', 'Água e esgoto: serviços e titularidade', 'https://novaagenciavirtual.sabesp.com.br/auth/login', 7),
  ('Simulador Habitacional Caixa', 'Simulação de financiamento imobiliário', 'https://simuladorhabitacao.caixa.gov.br/simulacao', 8)
) AS v(title, description, url, position)
WHERE NOT EXISTS (SELECT 1 FROM public.useful_links);

-- =========================================================
-- 3. AVISOS EM TEMPO REAL (vendas e propostas)
-- =========================================================
-- O tempo real respeita as regras de acesso: o gestor recebe tudo, cada corretor só o que é dele.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'sales') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sales;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'purchase_proposals') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.purchase_proposals;
  END IF;
EXCEPTION WHEN undefined_object THEN
  RAISE NOTICE 'Publicação supabase_realtime não encontrada; os avisos usarão a verificação periódica.';
END $$;


-- ---------- 2) Anexos Word (.docx) ----------
-- Smart scan passa a aceitar documentos do Word (.docx) como anexo de contratos e propostas.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
  'image/webp'
]
WHERE id IN ('sale-contracts', 'proposal-files');


-- ---------- 3) Datas em Brasília ----------
-- Datas "de hoje" no horário de Brasília.
-- current_date no banco é UTC: a partir das 21h (Brasília) já é o dia seguinte. A roleta gerada à noite
-- caía no dia seguinte enquanto a tela consultava o dia de hoje (attendance_local_date()).

CREATE OR REPLACE FUNCTION public._generate_attendance_order_core(
  _broker_ids uuid[],
  _created_by uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  resolved_day_id uuid;
  clean_ids uuid[];
BEGIN
  SELECT coalesce(
    array_agg(b.id ORDER BY b.id),
    ARRAY[]::uuid[]
  )
  INTO clean_ids
  FROM public.brokers b
  WHERE b.active = true
    AND b.id = ANY(coalesce(_broker_ids, ARRAY[]::uuid[]));

  IF cardinality(clean_ids) = 0 THEN
    RAISE EXCEPTION 'Selecione pelo menos um corretor ativo.';
  END IF;

  INSERT INTO public.attendance_days(
    attendance_date,
    created_by
  )
  VALUES (
    public.attendance_local_date(),
    _created_by
  )
  ON CONFLICT (attendance_date)
  DO UPDATE SET
    created_by = coalesce(
      public.attendance_days.created_by,
      EXCLUDED.created_by
    )
  RETURNING id
  INTO resolved_day_id;

  INSERT INTO public.attendance_entries(
    day_id,
    broker_id,
    status,
    updated_at
  )
  SELECT
    resolved_day_id,
    broker_id,
    'present'::public.attendance_status,
    clock_timestamp()
  FROM unnest(clean_ids) AS broker_id
  ON CONFLICT (day_id, broker_id)
  DO NOTHING;

  UPDATE public.attendance_entries
  SET
    status = 'present',
    updated_at = clock_timestamp()
  WHERE day_id = resolved_day_id
    AND broker_id = ANY(clean_ids)
    AND status = 'absent';

  UPDATE public.attendance_entries
  SET
    status = 'absent',
    draw_order = NULL,
    updated_at = clock_timestamp()
  WHERE day_id = resolved_day_id
    AND NOT (broker_id = ANY(clean_ids))
    AND status <> 'absent';

  PERFORM public._draw_attendance_order_core(resolved_day_id);

  RETURN resolved_day_id;
END;
$$;

REVOKE ALL ON FUNCTION public._generate_attendance_order_core(uuid[], uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._generate_attendance_order_core(uuid[], uuid) TO service_role;

-- Padrões de data das tabelas também em Brasília.
ALTER TABLE public.attendance_days ALTER COLUMN attendance_date SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
ALTER TABLE public.property_captures ALTER COLUMN captured_at SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
ALTER TABLE public.financial_expenses ALTER COLUMN expense_date SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
ALTER TABLE public.personal_expenses ALTER COLUMN expense_date SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
ALTER TABLE public.personal_incomes ALTER COLUMN income_date SET DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date);
