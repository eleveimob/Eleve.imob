-- Correções da revisão adversarial: não mesclar venda com pagamentos nem sobre comissão em %; possível duplicata vai para quarentena (tolerância de ±1 dia);
-- lead importado não dispara alerta de inatividade (last_activity_at = agora), 'lost' entra arquivado (o bot de WhatsApp não o reaproveita); dedupe de lead ignora os do legado e exige a mesma transação no casamento por nome; dedupe financeiro só contra o que não veio da importação.

CREATE OR REPLACE FUNCTION public.legacy_imp_sale(_batch uuid, r jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  lid text := r->>'legacy_id'; h text := r->>'source_hash'; owner uuid := nullif(r->>'owner', '')::uuid; fifty uuid := nullif(r->>'fifty', '')::uuid;
  nid uuid := (r->>'new_id')::uuid; val numeric := (r->>'value')::numeric; d date := (r->>'date')::date; coord uuid := nullif(r->>'coordinator', '')::uuid;
  captors uuid[] := public.legacy_uuid_array(r->'captors'); managers uuid[] := public.legacy_uuid_array(r->'managers');
  ex public.sales%ROWTYPE; prev jsonb := '{}'::jsonb; changed boolean := false; weak uuid; note text := r->>'notes'; comm numeric := nullif(r->>'commission', '')::numeric;
BEGIN
  IF public.legacy_done('sale', lid) THEN RETURN jsonb_build_object('action', 'ignored', 'reason', 'já importado'); END IF;
  IF owner IS NULL THEN
    PERFORM public.legacy_map_put('sale', lid, NULL, _batch, 'quarantine', h, 'dono sem correspondência no sistema atual');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'dono sem correspondência no sistema atual');
  END IF;
  IF coord IS NOT NULL AND NOT public.legacy_coordinator_ok(coord, owner, fifty) THEN coord := NULL; note := note || ' Coordenação não vinculada (não elegível no sistema atual).'; END IF;

  -- Já existe no sistema atual? (mesmo cliente, valor e corretor; mesma data ou mesmo mês comercial)
  SELECT s.* INTO ex FROM public.sales s
   WHERE s.source_system IS DISTINCT FROM 'legado-pocketbase' AND s.status <> 'cancelled'
     AND public.legacy_norm(s.buyer_name) = public.legacy_norm(r->>'name') AND public.legacy_norm(r->>'name') IS NOT NULL
     AND s.sale_value = val AND (s.broker_id IN (owner, fifty) OR s.fifty_broker_id IN (owner, fifty))
     AND (public.commercial_competence(s.sale_date) = public.commercial_competence(d) OR s.sale_date BETWEEN d - 1 AND d + 1)
   ORDER BY (s.sale_date = d) DESC, s.created_at LIMIT 1;
  IF FOUND THEN
    IF EXISTS (SELECT 1 FROM public.financial_payments fp WHERE fp.sale_id = ex.id) THEN
      PERFORM public.legacy_map_put('sale', lid, ex.id, _batch, 'ignored', h, 'venda existente já tem pagamentos financeiros: não mesclar, revisar');
      RETURN jsonb_build_object('action', 'ignored', 'reason', 'venda existente já tem pagamentos financeiros: não mesclar, revisar');
    END IF;
    IF ex.commission_amount IS NULL AND ex.commission_pct IS NULL AND comm IS NOT NULL THEN prev := prev || jsonb_build_object('commission_amount', NULL); changed := true; END IF;
    IF coalesce(cardinality(ex.captor_broker_ids), 0) = 0 AND cardinality(captors) > 0 THEN prev := prev || jsonb_build_object('captor_broker_ids', ex.captor_broker_ids); changed := true; END IF;
    IF coalesce(cardinality(ex.manager_broker_ids), 0) = 0 AND cardinality(managers) > 0 THEN prev := prev || jsonb_build_object('manager_broker_ids', ex.manager_broker_ids); changed := true; END IF;
    IF ex.coordinator_broker_id IS NULL AND coord IS NOT NULL THEN prev := prev || jsonb_build_object('coordinator_broker_id', NULL); changed := true; END IF;
    IF nullif(btrim(coalesce(ex.notes, '')), '') IS NULL THEN prev := prev || jsonb_build_object('notes', ex.notes); changed := true; END IF;
    IF changed THEN
      UPDATE public.sales SET
        commission_amount = CASE WHEN prev ? 'commission_amount' THEN comm ELSE commission_amount END,
        captor_broker_ids = CASE WHEN prev ? 'captor_broker_ids' THEN captors ELSE captor_broker_ids END,
        manager_broker_ids = CASE WHEN prev ? 'manager_broker_ids' THEN managers ELSE manager_broker_ids END,
        coordinator_broker_id = CASE WHEN prev ? 'coordinator_broker_id' THEN coord ELSE coordinator_broker_id END,
        notes = CASE WHEN prev ? 'notes' THEN note ELSE notes END
       WHERE id = ex.id;
      PERFORM public.legacy_map_put('sale', lid, ex.id, _batch, 'merged', h, 'venda já existia: campos vazios preenchidos', '{}'::jsonb, prev);
      RETURN jsonb_build_object('action', 'merged', 'reason', 'venda já existia: campos vazios preenchidos');
    END IF;
    PERFORM public.legacy_map_put('sale', lid, ex.id, _batch, 'ignored', h, 'venda já existia e nada faltava');
    RETURN jsonb_build_object('action', 'ignored', 'reason', 'venda já existia e nada faltava');
  END IF;

  -- Candidato fraco (mesmo cliente e corretor, valor/data diferentes): insere e sinaliza para revisão.
  SELECT s.id INTO weak FROM public.sales s
   WHERE s.source_system IS DISTINCT FROM 'legado-pocketbase' AND s.status <> 'cancelled' AND s.broker_id = owner
     AND public.legacy_norm(s.buyer_name) = public.legacy_norm(r->>'name') AND public.legacy_norm(r->>'name') IS NOT NULL LIMIT 1;

  IF weak IS NOT NULL THEN
    PERFORM public.legacy_map_put('sale', lid, NULL, _batch, 'quarantine', h, 'possível duplicata (mesmo cliente e corretor, valor ou data diferentes): revisar');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'possível duplicata (mesmo cliente e corretor, valor ou data diferentes): revisar');
  END IF;
  PERFORM set_config('eleve.legacy_import', 'on', true);
  INSERT INTO public.sales (id, broker_id, property_code, sale_value, sale_date, status, notes, created_at, updated_at, is_fifty, fifty_broker_id, commission_amount,
                            captor_broker_ids, manager_broker_ids, coordinator_broker_id, source_system, source_id, buyer_name)
  VALUES (nid, owner, r->>'code', val, d, (r->>'status')::public.sale_status, note, (r->>'created_at')::timestamptz, (r->>'created_at')::timestamptz,
          fifty IS NOT NULL, fifty, comm, captors, managers, coord, 'legado-pocketbase', lid, nullif(r->>'name', ''));
  PERFORM public.legacy_map_put('sale', lid, nid, _batch, 'inserted', h, NULL, jsonb_build_object('weak_candidate', weak IS NOT NULL));
  RETURN jsonb_build_object('action', 'inserted', 'weak', weak IS NOT NULL);
END $$;

CREATE OR REPLACE FUNCTION public.legacy_imp_rental(_batch uuid, r jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  lid text := r->>'legacy_id'; h text := r->>'source_hash'; owner uuid := nullif(r->>'owner', '')::uuid; nid uuid := (r->>'new_id')::uuid;
  val numeric := (r->>'rent')::numeric; d date := (r->>'date')::date;
  partners uuid[] := public.legacy_uuid_array(r->'partners'); captors uuid[] := public.legacy_uuid_array(r->'captors'); managers uuid[] := public.legacy_uuid_array(r->'managers');
  ex public.rentals%ROWTYPE; prev jsonb := '{}'::jsonb; changed boolean := false; weak uuid;
BEGIN
  IF public.legacy_done('rental', lid) THEN RETURN jsonb_build_object('action', 'ignored', 'reason', 'já importado'); END IF;
  IF owner IS NULL THEN
    PERFORM public.legacy_map_put('rental', lid, NULL, _batch, 'quarantine', h, 'dono sem correspondência no sistema atual');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'dono sem correspondência no sistema atual');
  END IF;
  SELECT x.* INTO ex FROM public.rentals x
   WHERE x.source_system IS DISTINCT FROM 'legado-pocketbase' AND x.status <> 'cancelled'
     AND public.legacy_norm(x.tenant_name) = public.legacy_norm(r->>'name') AND public.legacy_norm(r->>'name') IS NOT NULL
     AND x.rent_value = val AND (x.broker_id = owner OR owner = ANY (coalesce(x.partner_broker_ids, ARRAY[]::uuid[])) OR x.broker_id = ANY (partners))
     AND (public.commercial_competence(x.contract_date) = public.commercial_competence(d) OR x.contract_date BETWEEN d - 1 AND d + 1)
   ORDER BY (x.contract_date = d) DESC, x.created_at LIMIT 1;
  IF FOUND THEN
    IF coalesce(cardinality(ex.captor_broker_ids), 0) = 0 AND cardinality(captors) > 0 THEN prev := prev || jsonb_build_object('captor_broker_ids', ex.captor_broker_ids); changed := true; END IF;
    IF coalesce(cardinality(ex.manager_broker_ids), 0) = 0 AND cardinality(managers) > 0 THEN prev := prev || jsonb_build_object('manager_broker_ids', ex.manager_broker_ids); changed := true; END IF;
    IF coalesce(cardinality(ex.partner_broker_ids), 0) = 0 AND cardinality(partners) > 0 THEN prev := prev || jsonb_build_object('partner_broker_ids', ex.partner_broker_ids); changed := true; END IF;
    IF ex.administration IS NULL AND r->>'administration' IS NOT NULL THEN prev := prev || jsonb_build_object('administration', NULL); changed := true; END IF;
    IF nullif(btrim(coalesce(ex.notes, '')), '') IS NULL THEN prev := prev || jsonb_build_object('notes', ex.notes); changed := true; END IF;
    IF changed THEN
      UPDATE public.rentals SET
        captor_broker_ids = CASE WHEN prev ? 'captor_broker_ids' THEN captors ELSE captor_broker_ids END,
        manager_broker_ids = CASE WHEN prev ? 'manager_broker_ids' THEN managers ELSE manager_broker_ids END,
        partner_broker_ids = CASE WHEN prev ? 'partner_broker_ids' THEN partners ELSE partner_broker_ids END,
        administration = CASE WHEN prev ? 'administration' THEN r->>'administration' ELSE administration END,
        notes = CASE WHEN prev ? 'notes' THEN r->>'notes' ELSE notes END
       WHERE id = ex.id;
      PERFORM public.legacy_map_put('rental', lid, ex.id, _batch, 'merged', h, 'locação já existia: campos vazios preenchidos', '{}'::jsonb, prev);
      RETURN jsonb_build_object('action', 'merged', 'reason', 'locação já existia: campos vazios preenchidos');
    END IF;
    PERFORM public.legacy_map_put('rental', lid, ex.id, _batch, 'ignored', h, 'locação já existia e nada faltava');
    RETURN jsonb_build_object('action', 'ignored', 'reason', 'locação já existia e nada faltava');
  END IF;
  SELECT x.id INTO weak FROM public.rentals x WHERE x.source_system IS DISTINCT FROM 'legado-pocketbase' AND x.status <> 'cancelled' AND x.broker_id = owner
     AND public.legacy_norm(x.tenant_name) = public.legacy_norm(r->>'name') AND public.legacy_norm(r->>'name') IS NOT NULL LIMIT 1;
  IF weak IS NOT NULL THEN
    PERFORM public.legacy_map_put('rental', lid, NULL, _batch, 'quarantine', h, 'possível duplicata (mesmo inquilino e corretor, valor ou data diferentes): revisar');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'possível duplicata (mesmo inquilino e corretor, valor ou data diferentes): revisar');
  END IF;
  PERFORM set_config('eleve.legacy_import', 'on', true);
  INSERT INTO public.rentals (id, broker_id, property_code, rent_value, contract_date, status, administration, tenant_name, commission_amount, partner_broker_ids, captor_broker_ids,
                              manager_broker_ids, notes, created_by, source_system, source_id, created_at, updated_at)
  VALUES (nid, owner, r->>'code', val, d, r->>'status', r->>'administration', nullif(r->>'name', ''), NULL, partners, captors, managers, r->>'notes', NULL,
          'legado-pocketbase', lid, (r->>'created_at')::timestamptz, (r->>'created_at')::timestamptz);
  PERFORM public.legacy_map_put('rental', lid, nid, _batch, 'inserted', h, NULL, jsonb_build_object('weak_candidate', weak IS NOT NULL));
  RETURN jsonb_build_object('action', 'inserted', 'weak', weak IS NOT NULL);
END $$;

CREATE OR REPLACE FUNCTION public.legacy_imp_lead(_batch uuid, r jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  lid text := r->>'legacy_id'; h text := r->>'source_hash'; owner uuid := nullif(r->>'owner', '')::uuid; nid uuid := (r->>'new_id')::uuid;
  fifty uuid[] := public.legacy_uuid_array(r->'fifty'); ex public.leads%ROWTYPE; prev jsonb := '{}'::jsonb; changed boolean := false;
  v_phone text := nullif(r->>'phone', ''); v_email text := nullif(lower(r->>'email'), '');
BEGIN
  IF public.legacy_done('lead', lid) THEN RETURN jsonb_build_object('action', 'ignored', 'reason', 'já importado'); END IF;
  IF owner IS NULL THEN
    PERFORM public.legacy_map_put('lead', lid, NULL, _batch, 'quarantine', h, 'dono sem correspondência no sistema atual');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'dono sem correspondência no sistema atual');
  END IF;
  SELECT l.* INTO ex FROM public.leads l
   WHERE l.owner_broker_id = owner AND NOT ('legado' = ANY (coalesce(l.tags, ARRAY[]::text[]))) AND l.external_id IS DISTINCT FROM lid
     AND ((v_phone IS NOT NULL AND l.phone = v_phone) OR (v_email IS NOT NULL AND lower(l.email) = v_email)
          OR (public.legacy_norm(l.name) = public.legacy_norm(r->>'name') AND public.legacy_norm(r->>'name') IS NOT NULL AND l.transaction IS NOT DISTINCT FROM r->>'transaction'))
   ORDER BY l.created_at LIMIT 1;
  IF FOUND THEN
    IF ex.phone IS NULL AND v_phone IS NOT NULL THEN prev := prev || jsonb_build_object('phone', NULL); changed := true; END IF;
    IF ex.email IS NULL AND v_email IS NOT NULL THEN prev := prev || jsonb_build_object('email', NULL); changed := true; END IF;
    IF nullif(btrim(coalesce(ex.notes, '')), '') IS NULL AND nullif(r->>'notes', '') IS NOT NULL THEN prev := prev || jsonb_build_object('notes', ex.notes); changed := true; END IF;
    IF changed THEN
      PERFORM set_config('eleve.legacy_import', 'on', true);
      UPDATE public.leads SET phone = CASE WHEN prev ? 'phone' THEN v_phone ELSE leads.phone END, email = CASE WHEN prev ? 'email' THEN v_email ELSE leads.email END,
                              notes = CASE WHEN prev ? 'notes' THEN r->>'notes' ELSE leads.notes END WHERE id = ex.id;
      PERFORM public.legacy_map_put('lead', lid, ex.id, _batch, 'merged', h, 'lead já existia: campos vazios preenchidos', '{}'::jsonb, prev);
      RETURN jsonb_build_object('action', 'merged', 'reason', 'lead já existia: campos vazios preenchidos');
    END IF;
    PERFORM public.legacy_map_put('lead', lid, ex.id, _batch, 'ignored', h, 'lead já existia e nada faltava');
    RETURN jsonb_build_object('action', 'ignored', 'reason', 'lead já existia e nada faltava');
  END IF;
  PERFORM set_config('eleve.legacy_import', 'on', true);
  -- Entra ARQUIVADO: o aviso de "novo lead" só dispara para INSERT de lead não arquivado. O lote libera os leads em seguida (UPDATE não avisa).
  INSERT INTO public.leads (id, source, external_id, name, phone, email, transaction, stage, owner_broker_id, notes, tags, raw, is_fifty, fifty_broker_ids, created_at, updated_at,
                            last_activity_at, archived_at, archived_reason, created_by)
  VALUES (nid, r->>'source', lid, coalesce(nullif(r->>'name', ''), 'Sem nome'), v_phone, v_email, r->>'transaction', r->>'stage', owner, nullif(r->>'notes', ''), ARRAY['legado'],
          jsonb_build_object('legacy', true, 'source_system', 'legado-pocketbase', 'origem_original', r->>'source_original', 'etapa_original', r->>'stage_original', 'info', r->>'info'),
          cardinality(fifty) > 0, fifty, (r->>'created_at')::timestamptz, (r->>'updated_at')::timestamptz, now(), now(),
          CASE WHEN r->>'stage' = 'lost' THEN 'legado' ELSE 'importação em andamento' END, NULL);
  PERFORM public.legacy_map_put('lead', lid, nid, _batch, 'inserted', h, NULL, jsonb_build_object('hold', r->>'stage' <> 'lost'));
  RETURN jsonb_build_object('action', 'inserted');
END $$;

CREATE OR REPLACE FUNCTION public.legacy_imp_finance(_batch uuid, r jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  lid text := r->>'legacy_id'; h text := r->>'source_hash'; owner uuid := nullif(r->>'owner_user', '')::uuid; v_amount numeric := nullif(r->>'amount', '')::numeric;
  d date := (r->>'date')::date; nid uuid; income boolean := r->>'kind' = 'income'; dup uuid;
BEGIN
  IF public.legacy_done('finance', lid) THEN RETURN jsonb_build_object('action', 'ignored', 'reason', 'já importado'); END IF;
  IF owner IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = owner) THEN
    PERFORM public.legacy_map_put('finance', lid, NULL, _batch, 'quarantine', h, 'dono sem conta de acesso no sistema atual');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'dono sem conta de acesso no sistema atual');
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 THEN
    PERFORM public.legacy_map_put('finance', lid, NULL, _batch, 'quarantine', h, 'valor zero ou inválido');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'valor zero ou inválido');
  END IF;
  IF d IS NULL THEN
    PERFORM public.legacy_map_put('finance', lid, NULL, _batch, 'quarantine', h, 'sem data utilizável');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'sem data utilizável');
  END IF;
  IF income THEN
    SELECT i.id INTO dup FROM public.personal_incomes i WHERE i.created_by = owner AND i.income_date = d AND i.amount = v_amount AND public.legacy_norm(i.description) = public.legacy_norm(r->>'description')
       AND i.import_hash IS NULL LIMIT 1;
  ELSE
    SELECT e.id INTO dup FROM public.personal_expenses e WHERE e.created_by = owner AND e.expense_date = d AND e.amount = v_amount AND public.legacy_norm(e.description) = public.legacy_norm(r->>'description')
       AND e.import_hash IS NULL LIMIT 1;
  END IF;
  IF dup IS NOT NULL THEN
    PERFORM public.legacy_map_put('finance', lid, dup, _batch, 'ignored', h, 'lançamento idêntico já existia');
    RETURN jsonb_build_object('action', 'ignored', 'reason', 'lançamento idêntico já existia');
  END IF;
  nid := gen_random_uuid();
  IF income THEN
    INSERT INTO public.personal_incomes (id, income_date, category, description, amount, notes, created_by, created_at, updated_at, due_date, paid_date, status, import_hash)
    VALUES (nid, d, r->>'category', r->>'description', v_amount, r->>'notes', owner, (r->>'created_at')::timestamptz, (r->>'created_at')::timestamptz, d, nullif(r->>'paid_date', '')::date, r->>'status', r->>'import_hash');
  ELSE
    INSERT INTO public.personal_expenses (id, expense_date, category, description, amount, notes, created_by, created_at, updated_at, due_date, paid_date, status, import_hash)
    VALUES (nid, d, r->>'category', r->>'description', v_amount, r->>'notes', owner, (r->>'created_at')::timestamptz, (r->>'created_at')::timestamptz, d, nullif(r->>'paid_date', '')::date, r->>'status', r->>'import_hash');
  END IF;
  PERFORM public.legacy_map_put('finance', lid, nid, _batch, 'inserted', h, NULL, jsonb_build_object('kind', r->>'kind'));
  RETURN jsonb_build_object('action', 'inserted');
END $$;
