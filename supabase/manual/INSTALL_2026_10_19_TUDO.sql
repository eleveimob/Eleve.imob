-- =====================================================================
-- ELEVE · SQL COMPLETO desta rodada — partes 1 a 6 em ordem (pode rodar mais de uma vez)
-- Se você já rodou alguma parte, não tem problema: rode este arquivo inteiro.
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================


-- ############################ COMPLETO ############################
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


-- ############################ PARTE2 ############################
-- =====================================================================
-- ELEVE · SQL desta rodada (parte 2) — pode rodar mais de uma vez sem problema
--  1) Propostas em Fifty (corretor parceiro)
--  2) Excluir conta de acesso (somente o gestor)
--  3) Links úteis: logo personalizado
-- Requer a parte 1 (INSTALL_2026_10_19_COMPLETO.sql) já executada.
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- =========================================================
-- 1. Propostas em Fifty (dividida com outro corretor)
-- =========================================================
ALTER TABLE public.purchase_proposals
  ADD COLUMN IF NOT EXISTS is_fifty boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS fifty_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL;

ALTER TABLE public.purchase_proposals DROP CONSTRAINT IF EXISTS purchase_proposals_fifty_check;
ALTER TABLE public.purchase_proposals
  ADD CONSTRAINT purchase_proposals_fifty_check
  CHECK ((NOT is_fifty AND fifty_broker_id IS NULL) OR (is_fifty AND fifty_broker_id IS NOT NULL AND fifty_broker_id <> broker_id));

CREATE INDEX IF NOT EXISTS purchase_proposals_fifty_idx ON public.purchase_proposals (fifty_broker_id) WHERE fifty_broker_id IS NOT NULL;

-- O corretor parceiro do Fifty também vê e atualiza a proposta.
DROP POLICY IF EXISTS "proposals read own or manager" ON public.purchase_proposals;
CREATE POLICY "proposals read own or manager" ON public.purchase_proposals
FOR SELECT TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id() OR fifty_broker_id = public.current_broker_id());

DROP POLICY IF EXISTS "proposals update own or manager" ON public.purchase_proposals;
CREATE POLICY "proposals update own or manager" ON public.purchase_proposals
FOR UPDATE TO authenticated
USING (public.is_admin() OR broker_id = public.current_broker_id() OR fifty_broker_id = public.current_broker_id())
WITH CHECK (public.is_admin() OR broker_id = public.current_broker_id() OR fifty_broker_id = public.current_broker_id());

-- =========================================================
-- 2. Excluir conta de acesso (somente o gestor)
-- Remove o login e o perfil. O cadastro do corretor, vendas, captações e
-- demais registros continuam; os campos "criado por" ficam em branco.
-- =========================================================
CREATE OR REPLACE FUNCTION public.admin_delete_user(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  target_email text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente o gestor pode excluir contas.';
  END IF;
  IF _user_id = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode excluir a sua própria conta.';
  END IF;

  SELECT coalesce(p.email, u.email) INTO target_email
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE u.id = _user_id;
  IF NOT FOUND THEN
    -- Perfil sem login (resto de uma exclusão antiga): remove só o perfil.
    DELETE FROM public.profiles WHERE id = _user_id;
    RETURN;
  END IF;

  IF lower(trim(coalesce(target_email, ''))) = 'arthur.barcellos@live.com' THEN
    RAISE EXCEPTION 'A conta principal da ELEVE não pode ser excluída.';
  END IF;

  DELETE FROM public.user_roles WHERE user_id = _user_id;
  DELETE FROM public.profiles WHERE id = _user_id;
  DELETE FROM auth.users WHERE id = _user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated, service_role;

-- =========================================================
-- 3. Links úteis: logo personalizado (opcional)
-- =========================================================
ALTER TABLE public.useful_links
  ADD COLUMN IF NOT EXISTS logo_url text CHECK (logo_url IS NULL OR (char_length(logo_url) <= 600 AND logo_url ~* '^https?://'));


-- ############################ PARTE3 ############################
-- =====================================================================
-- ELEVE · SQL parte 3 — exclusão completa de corretores (pode rodar mais de uma vez)
-- Rode depois das partes 1 e 2 (INSTALL_2026_10_19_COMPLETO.sql e INSTALL_2026_10_19_PARTE2.sql).
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- Exclusão de corretor pelo gestor, cuidando de todos os vínculos (antes a exclusão
-- direta falhava sempre que o corretor aparecia em Fifty, propostas ou pagamentos).
CREATE OR REPLACE FUNCTION public.admin_delete_broker(_broker_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  broker_name text;
  other_payments integer;
  removed_sales integer;
  removed_payments integer;
  removed_proposals integer;
  removed_captures integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente o gestor pode excluir corretores.';
  END IF;

  SELECT name INTO broker_name FROM public.brokers WHERE id = _broker_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Corretor não encontrado.';
  END IF;

  -- Pagamentos de vendas de OUTROS corretores em que ele recebe (captador, gerente, 2º vendedor/captador):
  -- excluir apagaria o histórico financeiro de outra pessoa, então a exclusão é recusada.
  SELECT count(*) INTO other_payments
  FROM public.financial_payments fp
  JOIN public.sales s ON s.id = fp.sale_id
  WHERE s.broker_id <> _broker_id
    AND _broker_id IN (fp.seller_broker_id, fp.captor_broker_id, fp.manager_broker_id, fp.seller_broker_2_id, fp.captor_broker_2_id);
  IF other_payments > 0 THEN
    RAISE EXCEPTION 'Não é possível excluir %: ele(a) aparece em % pagamento(s) de vendas de outros corretores (como captador, gerente ou Fifty). Excluir apagaria o histórico financeiro dessas vendas. No Financeiro, use "Desfazer" nesses pagamentos e troque o corretor antes de excluir.', broker_name, other_payments;
  END IF;

  -- Onde ele é só o parceiro do Fifty, o registro fica inteiro com o corretor principal.
  UPDATE public.sales SET fifty_broker_id = NULL, is_fifty = false WHERE fifty_broker_id = _broker_id;
  UPDATE public.property_captures SET fifty_broker_id = NULL, is_fifty = false WHERE fifty_broker_id = _broker_id;
  UPDATE public.purchase_proposals SET fifty_broker_id = NULL, is_fifty = false WHERE fifty_broker_id = _broker_id;

  -- O que é dele sai junto (como o aviso de exclusão informa).
  DELETE FROM public.financial_payments fp USING public.sales s WHERE fp.sale_id = s.id AND s.broker_id = _broker_id;
  GET DIAGNOSTICS removed_payments = ROW_COUNT;
  DELETE FROM public.purchase_proposals WHERE broker_id = _broker_id;
  GET DIAGNOSTICS removed_proposals = ROW_COUNT;
  DELETE FROM public.sales WHERE broker_id = _broker_id;
  GET DIAGNOSTICS removed_sales = ROW_COUNT;
  DELETE FROM public.property_captures WHERE broker_id = _broker_id;
  GET DIAGNOSTICS removed_captures = ROW_COUNT;

  -- A conta de login vinculada continua existindo, mas sem corretor (não vê dados).
  UPDATE public.profiles SET broker_id = NULL WHERE broker_id = _broker_id;

  DELETE FROM public.brokers WHERE id = _broker_id;

  RETURN jsonb_build_object(
    'name', broker_name,
    'sales', removed_sales,
    'payments', removed_payments,
    'proposals', removed_proposals,
    'captures', removed_captures
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_broker(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_broker(uuid) TO authenticated, service_role;


-- ############################ PARTE4 ############################
-- =====================================================================
-- ELEVE · SQL parte 4 — previsão de recebimentos (pode rodar mais de uma vez)
--  Data de recebimento da comissão na venda + função da previsão dos corretores.
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- Data prevista para a imobiliária receber a comissão (lida do contrato pelo smart scan)
-- e a função que alimenta a "Previsão de recebimentos" do corretor.
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS commission_due_date date;
CREATE INDEX IF NOT EXISTS sales_commission_due_idx ON public.sales (commission_due_date) WHERE commission_due_date IS NOT NULL;

-- Vendas em que o corretor logado recebe (vendedor, Fifty ou captador do imóvel), com vencimento
-- da comissão de 60 dias atrás até 60 dias à frente. Só os campos necessários para a previsão.
CREATE OR REPLACE FUNCTION public.my_receivables_forecast()
RETURNS TABLE (
  id uuid,
  broker_id uuid,
  fifty_broker_id uuid,
  property_code text,
  sale_value numeric,
  status text,
  commission_amount numeric,
  commission_pct numeric,
  commission_due_date date
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id, s.broker_id, s.fifty_broker_id, s.property_code, s.sale_value, s.status::text,
         s.commission_amount, s.commission_pct, s.commission_due_date
  FROM public.sales s
  WHERE public.current_broker_id() IS NOT NULL
    AND s.commission_due_date IS NOT NULL
    AND s.commission_due_date BETWEEN ((now() AT TIME ZONE 'America/Sao_Paulo')::date - 60) AND ((now() AT TIME ZONE 'America/Sao_Paulo')::date + 60)
    AND s.status::text <> 'cancelled'
    AND (
      s.broker_id = public.current_broker_id()
      OR s.fifty_broker_id = public.current_broker_id()
      OR EXISTS (
        SELECT 1 FROM public.property_captures c
        WHERE lower(trim(c.property_code)) = lower(trim(s.property_code))
          AND (c.broker_id = public.current_broker_id() OR c.fifty_broker_id = public.current_broker_id())
      )
    );
$$;

REVOKE ALL ON FUNCTION public.my_receivables_forecast() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_receivables_forecast() TO authenticated, service_role;


-- ############################ PARTE5 ############################
-- =====================================================================
-- ELEVE · SQL parte 5 — avisos de venda confirmados por usuário (pode rodar mais de uma vez)
--  O parabéns da venda assinada aparece uma única vez, em qualquer dispositivo.
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- Avisos de venda já exibidos para cada usuário (vale para todos os dispositivos):
--  gestor: 'new' (nova venda); corretor: 'registered' (venda registrada) e 'signed' (venda assinada).
CREATE TABLE IF NOT EXISTS public.sale_alert_acks (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('new', 'registered', 'signed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, sale_id, kind)
);

ALTER TABLE public.sale_alert_acks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sale_alert_acks FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.sale_alert_acks TO authenticated;
GRANT ALL ON public.sale_alert_acks TO service_role;

DROP POLICY IF EXISTS "sale alert acks own" ON public.sale_alert_acks;
CREATE POLICY "sale alert acks own" ON public.sale_alert_acks
FOR ALL TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());


-- ############################ PARTE6 ############################
-- =====================================================================
-- ELEVE · SQL parte 6 — posição do corretor no ranking (pode rodar mais de uma vez)
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- Posição do corretor logado no ranking (vendas e VGV) do mês ou do ano, sem expor os outros corretores.
-- Mesmas regras do ranking do gestor: só vendas assinadas; Fifty conta 0,5 venda e 50% do VGV para cada um;
-- empates dividem a posição; sem vendas no período = posição 0.
CREATE OR REPLACE FUNCTION public.my_ranking_position(_year integer, _month integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH credits AS (
    SELECT
      b.id AS broker_id,
      coalesce(sum(c.share) FILTER (WHERE c.status = 'signed'), 0) AS signed_count,
      coalesce(sum(c.share * c.sale_value) FILTER (WHERE c.status = 'signed'), 0) AS signed_vgv
    FROM public.brokers b
    LEFT JOIN LATERAL (
      SELECT
        s.status::text AS status,
        s.sale_value,
        CASE
          WHEN s.broker_id = b.id THEN CASE WHEN coalesce(s.is_fifty, false) AND s.fifty_broker_id IS NOT NULL THEN 0.5 ELSE 1 END
          WHEN coalesce(s.is_fifty, false) AND s.fifty_broker_id = b.id THEN 0.5
          ELSE 0
        END AS share
      FROM public.sales s
      WHERE (s.broker_id = b.id OR s.fifty_broker_id = b.id)
        AND extract(year FROM s.sale_date) = _year
        AND (_month IS NULL OR extract(month FROM s.sale_date) = _month)
    ) c ON true
    GROUP BY b.id
  ),
  ranked AS (
    SELECT
      broker_id,
      signed_count,
      signed_vgv,
      rank() OVER (ORDER BY signed_count DESC, signed_vgv DESC) AS sales_position,
      rank() OVER (ORDER BY signed_vgv DESC, signed_count DESC) AS vgv_position
    FROM credits
  )
  SELECT jsonb_build_object(
    'sales_position', CASE WHEN r.signed_count = 0 AND r.signed_vgv = 0 THEN 0 ELSE r.sales_position END,
    'vgv_position', CASE WHEN r.signed_count = 0 AND r.signed_vgv = 0 THEN 0 ELSE r.vgv_position END,
    'ranked_brokers', (SELECT count(*) FROM credits WHERE signed_count > 0 OR signed_vgv > 0),
    'total_brokers', (SELECT count(*) FROM credits),
    'signed_count', r.signed_count,
    'signed_vgv', r.signed_vgv
  )
  FROM ranked r
  WHERE r.broker_id = public.current_broker_id();
$$;

REVOKE ALL ON FUNCTION public.my_ranking_position(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_ranking_position(integer, integer) TO authenticated, service_role;
