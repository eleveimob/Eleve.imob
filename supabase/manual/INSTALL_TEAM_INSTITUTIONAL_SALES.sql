-- ELEVE - VÍNCULO DE CONTAS, INSTITUCIONAL, VENDA PELO CORRETOR E TRAVAS DO FINANCEIRO
-- Execute TODO este script de uma vez no SQL Editor do Lovable Cloud.
-- Idempotente: seguro para executar novamente.
-- Se aparecer o aviso sobre vendas duplicadas, o sistema continua funcionando; corrija as duplicadas e rode de novo.

-- ===== 1. Vínculo de conta com corretor =====
-- Vínculo manual entre a conta que fez login e um corretor já cadastrado.
-- Somente o gestor executa; uma conta por corretor; a conta principal não é alterada.

CREATE OR REPLACE FUNCTION public.link_user_to_broker(_user_id uuid, _broker_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_email text;
  conflict_user uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente o gestor pode vincular contas a corretores.';
  END IF;

  SELECT p.email INTO target_email FROM public.profiles p WHERE p.id = _user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário não encontrado.';
  END IF;

  IF lower(trim(coalesce(target_email, ''))) = 'arthur.barcellos@live.com' THEN
    RAISE EXCEPTION 'A conta principal não pode ser vinculada a um corretor.';
  END IF;

  -- Desvincular: a conta continua existindo, mas deixa de enxergar dados de qualquer corretor.
  IF _broker_id IS NULL THEN
    UPDATE public.profiles SET broker_id = NULL WHERE id = _user_id;
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.brokers WHERE id = _broker_id) THEN
    RAISE EXCEPTION 'Corretor não encontrado.';
  END IF;

  SELECT p.id INTO conflict_user
  FROM public.profiles p
  WHERE p.broker_id = _broker_id AND p.id <> _user_id
  LIMIT 1;
  IF conflict_user IS NOT NULL THEN
    RAISE EXCEPTION 'Este corretor já está vinculado a outra conta. Desvincule a outra conta primeiro.';
  END IF;

  UPDATE public.profiles
  SET broker_id = _broker_id,
      approved = true,
      access_status = 'approved',
      assigned_role = 'broker',
      approved_at = coalesce(approved_at, now()),
      approved_by = coalesce(approved_by, auth.uid()),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  WHERE id = _user_id;

  DELETE FROM public.user_roles WHERE user_id = _user_id;
  INSERT INTO public.user_roles (user_id, role)
  VALUES (_user_id, 'viewer'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  UPDATE public.brokers
  SET email = coalesce(email, NULLIF(trim(coalesce(target_email, '')), '')),
      active = true,
      updated_at = now()
  WHERE id = _broker_id;
END;
$$;

REVOKE ALL ON FUNCTION public.link_user_to_broker(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_user_to_broker(uuid, uuid) TO authenticated, service_role;

-- ===== 2. Institucional, venda pelo corretor e travas =====
-- INSTITUCIONAL (pautas de reunião + constituição), VENDAS PELO CORRETOR e TRAVAS DO FINANCEIRO

-- =========================================================
-- 1. PAUTAS DE REUNIÃO
-- =========================================================

CREATE TABLE IF NOT EXISTS public.meeting_agendas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  meeting_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date),
  meeting_time time without time zone,
  location text CHECK (location IS NULL OR char_length(location) <= 160),
  share_code text NOT NULL UNIQUE DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.meeting_agenda_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agenda_id uuid NOT NULL REFERENCES public.meeting_agendas(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 500),
  done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS meeting_agendas_date_idx ON public.meeting_agendas (meeting_date DESC);
CREATE INDEX IF NOT EXISTS meeting_agenda_items_agenda_idx ON public.meeting_agenda_items (agenda_id, position);

DROP TRIGGER IF EXISTS meeting_agendas_touch ON public.meeting_agendas;
CREATE TRIGGER meeting_agendas_touch BEFORE UPDATE ON public.meeting_agendas
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS meeting_agenda_items_touch ON public.meeting_agenda_items;
CREATE TRIGGER meeting_agenda_items_touch BEFORE UPDATE ON public.meeting_agenda_items
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.meeting_agendas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_agenda_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.meeting_agendas FROM PUBLIC, anon;
REVOKE ALL ON public.meeting_agenda_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.meeting_agendas TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.meeting_agenda_items TO authenticated;
GRANT ALL ON public.meeting_agendas TO service_role;
GRANT ALL ON public.meeting_agenda_items TO service_role;

DROP POLICY IF EXISTS "agendas read team" ON public.meeting_agendas;
CREATE POLICY "agendas read team" ON public.meeting_agendas
FOR SELECT TO authenticated
USING (public.is_admin() OR public.current_broker_id() IS NOT NULL);

DROP POLICY IF EXISTS "agendas manager write" ON public.meeting_agendas;
CREATE POLICY "agendas manager write" ON public.meeting_agendas
FOR ALL TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "agenda items read team" ON public.meeting_agenda_items;
CREATE POLICY "agenda items read team" ON public.meeting_agenda_items
FOR SELECT TO authenticated
USING (public.is_admin() OR public.current_broker_id() IS NOT NULL);

DROP POLICY IF EXISTS "agenda items manager write" ON public.meeting_agenda_items;
CREATE POLICY "agenda items manager write" ON public.meeting_agenda_items
FOR ALL TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Link "live" da pauta: somente leitura, por código aleatório, sem login.
CREATE OR REPLACE FUNCTION public.get_public_meeting_agenda(_code text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'title', a.title,
    'meeting_date', a.meeting_date,
    'meeting_time', a.meeting_time,
    'location', a.location,
    'items', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object('id', i.id, 'content', i.content, 'done', i.done)
        ORDER BY i.position, i.created_at
      )
      FROM public.meeting_agenda_items i
      WHERE i.agenda_id = a.id
    ), '[]'::jsonb)
  )
  FROM public.meeting_agendas a
  WHERE char_length(coalesce(_code, '')) BETWEEN 8 AND 40
    AND a.share_code = _code
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_meeting_agenda(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_meeting_agenda(text) TO anon, authenticated, service_role;

-- Marcar/desmarcar um item direto no link live (quem tem o link da pauta pode riscar os itens dela).
CREATE OR REPLACE FUNCTION public.toggle_public_meeting_agenda_item(_code text, _item_id uuid, _done boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF char_length(coalesce(_code, '')) NOT BETWEEN 8 AND 40 THEN
    RETURN false;
  END IF;

  UPDATE public.meeting_agenda_items i
  SET done = coalesce(_done, false)
  FROM public.meeting_agendas a
  WHERE i.id = _item_id
    AND a.id = i.agenda_id
    AND a.share_code = _code;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_public_meeting_agenda_item(text, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toggle_public_meeting_agenda_item(text, uuid, boolean) TO anon, authenticated, service_role;

-- =========================================================
-- 2. CONSTITUIÇÃO / REGRAS GERAIS DOS CORRETORES
-- =========================================================

CREATE TABLE IF NOT EXISTS public.company_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 20000),
  position integer NOT NULL DEFAULT 0,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS company_rules_position_idx ON public.company_rules (position);

DROP TRIGGER IF EXISTS company_rules_touch ON public.company_rules;
CREATE TRIGGER company_rules_touch BEFORE UPDATE ON public.company_rules
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.company_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_rules FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_rules TO authenticated;
GRANT ALL ON public.company_rules TO service_role;

DROP POLICY IF EXISTS "rules read team" ON public.company_rules;
CREATE POLICY "rules read team" ON public.company_rules
FOR SELECT TO authenticated
USING (public.is_admin() OR public.current_broker_id() IS NOT NULL);

DROP POLICY IF EXISTS "rules manager write" ON public.company_rules;
CREATE POLICY "rules manager write" ON public.company_rules
FOR ALL TO authenticated
USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Modelo inicial (somente na primeira instalação). O gestor revisa e edita pela tela.
INSERT INTO public.company_rules (title, body, position)
SELECT v.title, v.body, v.position
FROM (VALUES
  ('Princípios e conduta', E'• Ética, transparência e respeito com clientes, proprietários e colegas.\n• Nenhum corretor fala em nome da ELEVE sem estar devidamente cadastrado e autorizado.\n• Informações de clientes e da imobiliária são confidenciais.\n• Postura profissional no atendimento, nas redes sociais e nos grupos de trabalho.', 1),
  ('Captação de imóveis', E'• Todo imóvel captado deve ser cadastrado no sistema com a autorização de comercialização assinada.\n• O captador é identificado no cadastro e participa do rateio da comissão conforme a tabela vigente.\n• Conflito de proprietário (imóvel já captado por outro corretor) é decidido pelo gestor, considerando a data da autorização.\n• Dados do proprietário não podem ser repassados a terceiros.', 2),
  ('Vendas e propostas', E'• Toda venda é lançada no sistema com o contrato anexado (smart scan) até 24 horas após a assinatura.\n• Vendas ficam "aguardando assinatura" até a confirmação do gestor.\n• Vendas em parceria Fifty dividem 50% / 50% do crédito de venda e do VGV.\n• Descontos e condições especiais exigem aprovação prévia do gestor.', 3),
  ('Comissões e pagamentos', E'• A autorização de pagamento é gerada pelo gestor após a venda assinada.\n• O rateio padrão da comissão da imobiliária é: vendedor 35%, captador 10%, gerente 5%, e o restante é da ELEVE.\n• O pagamento só é efetuado após o recebimento da comissão pela imobiliária.\n• Cada corretor assina o comprovante do que recebeu.', 4),
  ('Parcerias com outras imobiliárias', E'• Parcerias devem ser comunicadas ao gestor antes de qualquer compromisso.\n• A divisão da comissão com a imobiliária parceira é definida por escrito antes da visita.\n• É proibido repassar proprietário ou comprador da ELEVE para parceiros sem autorização.\n• O contrato de parceria deve ser arquivado no sistema.', 5),
  ('Locação', E'• Locações seguem o mesmo cadastro e a mesma autorização de captação das vendas.\n• Documentação completa de locatário e fiador/garantia antes de qualquer assinatura.\n• Valores de taxa de administração e de intermediação seguem a tabela vigente definida pelo gestor.', 6),
  ('Atendimento, roleta e plantão', E'• A roleta define a ordem de atendimento do dia; o corretor deve manter seu status atualizado.\n• Quem estiver fora do plantão marca "ausente" ou "em visita" para não perder a vez injustamente.\n• Atendimentos devem ser registrados e acompanhados até o desfecho.', 7),
  ('Uso do sistema e dados', E'• Cada corretor usa somente a própria conta, e a senha é pessoal e intransferível.\n• Cada corretor enxerga apenas as próprias vendas, captações, metas e resultados.\n• É proibido compartilhar documentos, contratos ou dados de clientes fora da empresa.\n• Suspeita de acesso indevido deve ser comunicada imediatamente ao gestor.', 8),
  ('Marketing e divulgação', E'• Fotos e anúncios usam a marca d''água padrão da ELEVE.\n• Divulgação de imóveis apenas com autorização de comercialização vigente.\n• Materiais e postagens seguem a identidade visual da imobiliária.', 9),
  ('Disposições gerais', E'• Casos omissos são decididos pelo gestor.\n• Esta constituição pode ser atualizada a qualquer momento pelo gestor; a versão vigente é sempre a exibida nesta página.', 10)
) AS v(title, body, position)
WHERE NOT EXISTS (SELECT 1 FROM public.company_rules);

-- =========================================================
-- 3. CORRETOR REGISTRA A PRÓPRIA VENDA (sempre "aguardando assinatura")
-- =========================================================

DROP POLICY IF EXISTS "sales broker self insert" ON public.sales;
CREATE POLICY "sales broker self insert" ON public.sales
FOR INSERT TO authenticated
WITH CHECK (
  public.current_broker_id() IS NOT NULL
  AND broker_id = public.current_broker_id()
  AND status::text = 'pending_signature'
  AND coalesce(is_fifty, false) = false
  AND fifty_broker_id IS NULL
);

-- =========================================================
-- 4. TRAVAS DO FINANCEIRO (valem para novos lançamentos)
-- =========================================================

ALTER TABLE public.financial_payments
  DROP CONSTRAINT IF EXISTS financial_payments_reconciles,
  ADD CONSTRAINT financial_payments_reconciles CHECK (
    abs(
      coalesce(seller_amount, 0) + coalesce(seller_amount_2, 0)
      + coalesce(captor_amount, 0) + coalesce(captor_amount_2, 0)
      + coalesce(manager_amount, 0) + coalesce(company_net_amount, 0)
      - coalesce(brokerage_commission_amount, 0)
    ) < 0.011
  ) NOT VALID,
  DROP CONSTRAINT IF EXISTS financial_payments_company_net_nonnegative,
  ADD CONSTRAINT financial_payments_company_net_nonnegative CHECK (company_net_amount >= 0) NOT VALID;

-- =========================================================
-- 5. ANTI-DUPLICIDADE: um imóvel não pode ter duas vendas ativas
--    (vendas caídas/canceladas não contam). Se já existirem duplicadas ativas,
--    o índice não é criado e um aviso é emitido; revise e rode novamente.
-- =========================================================

DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS sales_unique_active_property
    ON public.sales (upper(btrim(property_code)))
    WHERE status <> 'cancelled'::public.sale_status;
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'Existem vendas ativas duplicadas para o mesmo imóvel; índice anti-duplicidade NAO criado. Corrija as duplicadas e rode este bloco novamente.';
END $$;
