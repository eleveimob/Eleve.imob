-- Bloqueio de venda e de captação duplicadas (a única camada que não dá para burlar: vale para tela, RPC, importação, leitor de contrato e proposta).
-- "Mesma venda" = mesmo imóvel (código normalizado: sem acento, caixa, espaço, pontuação e zeros à esquerda) com venda ATIVA (status diferente de cancelada).
-- "Mesma captação" = mesmo imóvel normalizado com captação não recusada. Venda cancelada (distrato) libera o imóvel para uma nova venda.
-- Duplicidades que já existiam ficam intactas: o gatilho só age em registro novo, em troca de código e ao reativar uma venda cancelada.
-- Código de erro próprio: VD001 (venda) e VD002 (captação). Dois cliques ao mesmo tempo: a trava (advisory lock) faz a segunda tentativa esperar e falhar.

CREATE OR REPLACE FUNCTION public.normalize_property_code(_code text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO '' AS $$
  SELECT nullif(
    regexp_replace(
      regexp_replace(
        upper(translate(coalesce(_code, ''), 'ÁÀÃÂÄÉÈÊËÍÌÎÏÓÒÕÔÖÚÙÛÜÇáàãâäéèêëíìîïóòõôöúùûüç', 'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc')),
        '(^|[^0-9])0+([0-9])', '\1\2', 'g'),
      '[^A-Z0-9]', '', 'g'),
    '')
$$;

CREATE INDEX IF NOT EXISTS sales_property_key_active_idx ON public.sales (public.normalize_property_code(property_code)) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS property_captures_property_key_active_idx ON public.property_captures (public.normalize_property_code(property_code)) WHERE approval_status <> 'rejected';

-- Texto e dados do bloqueio, sem expor valor, comprador nem comissão: só quem lançou, quando e o estado.
CREATE OR REPLACE FUNCTION public.duplicate_notice(_kind text, _by text, _at timestamptz, _status text, _is_party boolean)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE
    WHEN _kind = 'sale' AND _is_party THEN format('Esta venda já foi lançada em %s por %s e você faz parte dela. Ela já aparece na sua conta.', to_char(_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY'), _by)
    WHEN _kind = 'sale' THEN format('Esta venda já foi lançada por %s em %s%s. Se você participou, peça para %s incluir você como parceiro Fifty ou fale com seu gerente.', _by, to_char(_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY'), CASE WHEN _status = 'pending_signature' THEN ' (aguardando assinatura)' ELSE '' END, _by)
    WHEN _is_party THEN format('Esta captação já foi lançada em %s por %s e você faz parte dela. Ela já aparece na sua conta.', to_char(_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY'), _by)
    ELSE format('Esta captação já foi lançada por %s em %s%s. Se você participou, peça para %s incluir você como parceiro Fifty ou fale com seu gerente.', _by, to_char(_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY'), CASE WHEN _status = 'pending' THEN ' (aguardando aprovação)' ELSE '' END, _by)
  END
$$;

-- Verificação antecipada para a tela (com o mesmo critério do gatilho).
CREATE OR REPLACE FUNCTION public.check_sale_duplicate(_property_code text, _exclude_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  me uuid := public.current_broker_id();
  k text := public.normalize_property_code(_property_code);
  s record; is_party boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É necessário estar autenticado.'; END IF;
  IF k IS NULL THEN RETURN jsonb_build_object('exists', false); END IF;
  SELECT x.id, x.broker_id, x.fifty_broker_id, x.seller_partner_ids, x.created_at, x.status::text AS status, b.name INTO s
    FROM public.sales x LEFT JOIN public.brokers b ON b.id = x.broker_id
   WHERE x.status <> 'cancelled' AND public.normalize_property_code(x.property_code) = k AND (_exclude_id IS NULL OR x.id <> _exclude_id)
   ORDER BY x.created_at LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('exists', false); END IF;
  is_party := me IS NOT NULL AND (me = s.broker_id OR me = s.fifty_broker_id OR me = ANY (coalesce(s.seller_partner_ids, '{}')));
  RETURN jsonb_build_object('exists', true, 'is_party', is_party, 'by', s.name, 'at', s.created_at, 'status', s.status,
    'sale_id', CASE WHEN is_party THEN s.id END, 'message', public.duplicate_notice('sale', coalesce(s.name, 'outro corretor'), s.created_at, s.status, is_party));
END $$;

CREATE OR REPLACE FUNCTION public.check_capture_duplicate(_property_code text, _exclude_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  me uuid := public.current_broker_id();
  k text := public.normalize_property_code(_property_code);
  c record; is_party boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É necessário estar autenticado.'; END IF;
  IF k IS NULL THEN RETURN jsonb_build_object('exists', false); END IF;
  SELECT x.id, x.broker_id, x.fifty_broker_id, x.co_broker_ids, x.created_at, x.approval_status AS status, b.name INTO c
    FROM public.property_captures x LEFT JOIN public.brokers b ON b.id = x.broker_id
   WHERE x.approval_status <> 'rejected' AND public.normalize_property_code(x.property_code) = k AND (_exclude_id IS NULL OR x.id <> _exclude_id)
   ORDER BY x.created_at LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('exists', false); END IF;
  is_party := me IS NOT NULL AND (me = c.broker_id OR me = c.fifty_broker_id OR me = ANY (coalesce(c.co_broker_ids, '{}')));
  RETURN jsonb_build_object('exists', true, 'is_party', is_party, 'by', c.name, 'at', c.created_at, 'status', c.status,
    'capture_id', CASE WHEN is_party THEN c.id END, 'message', public.duplicate_notice('capture', coalesce(c.name, 'outro corretor'), c.created_at, c.status, is_party));
END $$;
REVOKE ALL ON FUNCTION public.check_sale_duplicate(text, uuid), public.check_capture_duplicate(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_sale_duplicate(text, uuid), public.check_capture_duplicate(text, uuid) TO authenticated;

-- Gatilho da venda.
CREATE OR REPLACE FUNCTION public.block_duplicate_sale()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  k text := public.normalize_property_code(NEW.property_code);
  me uuid := public.current_broker_id();
  s record; is_party boolean;
BEGIN
  IF k IS NULL OR NEW.status = 'cancelled' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND k IS NOT DISTINCT FROM public.normalize_property_code(OLD.property_code) AND OLD.status <> 'cancelled' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('sale:' || k, 0));
  SELECT x.id, x.broker_id, x.fifty_broker_id, x.seller_partner_ids, x.created_at, x.status::text AS status, b.name INTO s
    FROM public.sales x LEFT JOIN public.brokers b ON b.id = x.broker_id
   WHERE x.status <> 'cancelled' AND x.id <> NEW.id AND public.normalize_property_code(x.property_code) = k
   ORDER BY x.created_at LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;
  is_party := me IS NOT NULL AND (me = s.broker_id OR me = s.fifty_broker_id OR me = ANY (coalesce(s.seller_partner_ids, '{}')));
  RAISE EXCEPTION '%', public.duplicate_notice('sale', coalesce(s.name, 'outro corretor'), s.created_at, s.status, is_party)
    USING ERRCODE = 'VD001', HINT = 'SALE_ALREADY_REGISTERED',
          DETAIL = jsonb_build_object('code', 'SALE_ALREADY_REGISTERED', 'by', s.name, 'at', s.created_at, 'status', s.status, 'is_party', is_party, 'sale_id', CASE WHEN is_party THEN s.id END)::text;
END $$;

-- Gatilho da captação. Captações que nascem da assinatura do link público (authorization_link_id) não são barradas aqui:
-- quem assina é o proprietário, sem tela para receber o bloqueio; elas entram na lista "Resolver duplicidades" do gestor.
CREATE OR REPLACE FUNCTION public.block_duplicate_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  k text := public.normalize_property_code(NEW.property_code);
  me uuid := public.current_broker_id();
  c record; is_party boolean;
BEGIN
  IF k IS NULL OR NEW.approval_status = 'rejected' OR NEW.authorization_link_id IS NOT NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND k IS NOT DISTINCT FROM public.normalize_property_code(OLD.property_code) AND OLD.approval_status <> 'rejected' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('capture:' || k, 0));
  SELECT x.id, x.broker_id, x.fifty_broker_id, x.co_broker_ids, x.created_at, x.approval_status AS status, b.name INTO c
    FROM public.property_captures x LEFT JOIN public.brokers b ON b.id = x.broker_id
   WHERE x.approval_status <> 'rejected' AND x.id <> NEW.id AND public.normalize_property_code(x.property_code) = k
   ORDER BY x.created_at LIMIT 1;
  IF NOT FOUND THEN RETURN NEW; END IF;
  is_party := me IS NOT NULL AND (me = c.broker_id OR me = c.fifty_broker_id OR me = ANY (coalesce(c.co_broker_ids, '{}')));
  RAISE EXCEPTION '%', public.duplicate_notice('capture', coalesce(c.name, 'outro corretor'), c.created_at, c.status, is_party)
    USING ERRCODE = 'VD002', HINT = 'CAPTURE_ALREADY_REGISTERED',
          DETAIL = jsonb_build_object('code', 'CAPTURE_ALREADY_REGISTERED', 'by', c.name, 'at', c.created_at, 'status', c.status, 'is_party', is_party, 'capture_id', CASE WHEN is_party THEN c.id END)::text;
END $$;
REVOKE ALL ON FUNCTION public.block_duplicate_sale(), public.block_duplicate_capture() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS a_block_duplicate_sale ON public.sales;
CREATE TRIGGER a_block_duplicate_sale BEFORE INSERT OR UPDATE OF property_code, status ON public.sales FOR EACH ROW EXECUTE FUNCTION public.block_duplicate_sale();
DROP TRIGGER IF EXISTS a_block_duplicate_capture ON public.property_captures;
CREATE TRIGGER a_block_duplicate_capture BEFORE INSERT OR UPDATE OF property_code, approval_status ON public.property_captures FOR EACH ROW EXECUTE FUNCTION public.block_duplicate_capture();

-- Lista para o gestor resolver as duplicidades antigas (somente leitura: nada é apagado nem cancelado aqui).
CREATE OR REPLACE FUNCTION public.list_duplicate_sales()
RETURNS TABLE(property_key text, total integer, sales jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Somente o gestor vê as duplicidades.'; END IF;
  RETURN QUERY
    SELECT public.normalize_property_code(s.property_code), count(*)::integer,
           jsonb_agg(jsonb_build_object('id', s.id, 'property_code', s.property_code, 'status', s.status, 'sale_date', s.sale_date, 'broker', b.name, 'created_at', s.created_at) ORDER BY s.created_at)
      FROM public.sales s LEFT JOIN public.brokers b ON b.id = s.broker_id
     WHERE s.status <> 'cancelled' AND public.normalize_property_code(s.property_code) IS NOT NULL
     GROUP BY 1 HAVING count(*) > 1 ORDER BY 1;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.list_duplicate_sales()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.list_duplicate_sales() FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.list_duplicate_sales()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.list_duplicate_sales() TO authenticated'; END IF; END $g$;
