-- Aplicação da importação do sistema legado: funções do importador (só service_role) e desfazer por lote.
-- Regras: nunca apaga nem sobrescreve; só preenche campo vazio de registro existente (e guarda o valor anterior para desfazer);
-- registro novo é inserido; reexecução não muda nada (mapa por registro de origem). Efeitos colaterais suprimidos: created_at
-- de vendas/locações já vem abaixo do corte de avisos, leads entram arquivados e são liberados em seguida (o aviso de "novo lead"
-- só dispara em INSERT de lead não arquivado) e as guardas de documento ficam dispensadas pela marca eleve.legacy_import.

CREATE OR REPLACE FUNCTION public.leads_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
begin
  if coalesce(current_setting('eleve.legacy_import', true), '') = 'on' then return new; end if;
  new.updated_at = now();
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION public.legacy_map_put(_entity text, _legacy text, _new uuid, _batch uuid, _action text, _hash text, _reason text, _meta jsonb DEFAULT '{}'::jsonb, _previous jsonb DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.legacy_import_map (entity, legacy_id, new_id, batch_id, action, source_hash, reason, meta, previous)
  VALUES (_entity, _legacy, _new, _batch, _action, _hash, _reason, coalesce(_meta, '{}'::jsonb), _previous)
  ON CONFLICT (entity, legacy_id) DO UPDATE
    SET new_id = EXCLUDED.new_id, batch_id = EXCLUDED.batch_id, action = EXCLUDED.action, source_hash = EXCLUDED.source_hash,
        reason = EXCLUDED.reason, meta = EXCLUDED.meta, previous = EXCLUDED.previous, updated_at = now();
$$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_map_put(text, text, uuid, uuid, text, text, text, jsonb, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_map_put(text, text, uuid, uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_map_put(text, text, uuid, uuid, text, text, text, jsonb, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_map_put(text, text, uuid, uuid, text, text, text, jsonb, jsonb) TO service_role'; END IF; END $g$;

-- Devolve a linha do mapa se o registro já foi tratado (inserido, mesclado ou ignorado); quarentena não conta (será reavaliada).
CREATE OR REPLACE FUNCTION public.legacy_done(_entity text, _legacy text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.legacy_import_map WHERE entity = _entity AND legacy_id = _legacy AND action IN ('inserted', 'merged', 'ignored'))
$$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_done(text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_done(text, text) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_done(text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_done(text, text) TO service_role'; END IF; END $g$;

-- ---------------------------------------------------------------- captação
CREATE OR REPLACE FUNCTION public.legacy_imp_capture(_batch uuid, r jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  lid text := r->>'legacy_id'; h text := r->>'source_hash'; owner uuid := nullif(r->>'owner', '')::uuid;
  nid uuid := (r->>'new_id')::uuid; code text := r->>'code'; k text := public.normalize_property_code(r->>'code');
  brokers uuid[]; ex public.property_captures%ROWTYPE; newco uuid[]; note text; pending boolean := coalesce((r->>'unmapped_brokers')::int, 0) > 0;
BEGIN
  IF public.legacy_done('capture', lid) THEN RETURN jsonb_build_object('action', 'ignored', 'reason', 'já importado'); END IF;
  IF owner IS NULL THEN
    PERFORM public.legacy_map_put('capture', lid, NULL, _batch, 'quarantine', h, 'dono sem correspondência no sistema atual');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'dono sem correspondência no sistema atual');
  END IF;
  IF NOT coalesce((r->>'validated')::boolean, false) THEN
    PERFORM public.legacy_map_put('capture', lid, NULL, _batch, 'quarantine', h, 'captação não validada no sistema anterior (decisão do gestor)');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'captação não validada no sistema anterior (decisão do gestor)');
  END IF;
  IF k IS NULL THEN
    PERFORM public.legacy_map_put('capture', lid, NULL, _batch, 'quarantine', h, 'código de captação vazio');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'código de captação vazio');
  END IF;
  SELECT coalesce(array_agg(x::uuid), ARRAY[]::uuid[]) INTO brokers FROM jsonb_array_elements_text(r->'brokers') x;

  SELECT * INTO ex FROM public.property_captures c
   WHERE c.purpose = 'sale' AND c.approval_status <> 'rejected' AND public.normalize_property_code(c.property_code) = k
   ORDER BY c.created_at LIMIT 1;
  IF FOUND THEN
    -- Mescla: só soma corretores que ainda não participam; nada é removido nem sobrescrito.
    newco := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(ex.co_broker_ids, ARRAY[]::uuid[]) || brokers) x
                    WHERE x IS NOT NULL AND x <> ex.broker_id AND x IS DISTINCT FROM ex.fifty_broker_id);
    IF newco IS DISTINCT FROM coalesce(ex.co_broker_ids, ARRAY[]::uuid[]) THEN
      PERFORM set_config('eleve.capture_sync', 'on', true);
      UPDATE public.property_captures SET co_broker_ids = newco WHERE id = ex.id;
      PERFORM public.legacy_map_put('capture', lid, ex.id, _batch, 'merged', h, 'código já existia: corretores somados', jsonb_build_object('pending_partner', pending), jsonb_build_object('co_broker_ids', coalesce(ex.co_broker_ids, ARRAY[]::uuid[])));
      RETURN jsonb_build_object('action', 'merged', 'reason', 'código já existia: corretores somados');
    END IF;
    PERFORM public.legacy_map_put('capture', lid, ex.id, _batch, 'ignored', h, 'código já existia com os mesmos corretores', jsonb_build_object('pending_partner', pending));
    RETURN jsonb_build_object('action', 'ignored', 'reason', 'código já existia com os mesmos corretores');
  END IF;

  note := 'Importada do sistema anterior.' || CASE WHEN coalesce((r->>'date_estimated')::boolean, false) THEN ' Data estimada pela data de criação.' ELSE '' END
          || CASE WHEN coalesce(r->>'return_note', '') <> '' THEN ' Observação de devolução: ' || (r->>'return_note') ELSE '' END
          || CASE WHEN pending THEN ' Parceiro sem correspondência no sistema atual.' ELSE '' END;
  PERFORM set_config('eleve.legacy_import', 'on', true);
  INSERT INTO public.property_captures (id, broker_id, property_code, property_value, captured_at, notes, created_at, updated_at, is_fifty, fifty_broker_id, co_broker_ids,
                                        approval_status, decided_at, source_system, source_id, purpose)
  VALUES (nid, brokers[1], code, 0, (r->>'captured_at')::date, note, (r->>'created_at')::timestamptz, (r->>'created_at')::timestamptz,
          cardinality(brokers) >= 2, brokers[2], CASE WHEN cardinality(brokers) >= 3 THEN brokers[3:cardinality(brokers)] ELSE ARRAY[]::uuid[] END,
          'approved', (r->>'created_at')::timestamptz, 'legado-pocketbase', lid, 'sale');
  PERFORM public.legacy_map_put('capture', lid, nid, _batch, 'inserted', h, NULL, jsonb_build_object('pending_partner', pending));
  RETURN jsonb_build_object('action', 'inserted');
END $$;

-- ---------------------------------------------------------------- venda
CREATE OR REPLACE FUNCTION public.legacy_coordinator_ok(_coord uuid, _owner uuid, _fifty uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT _coord IS NOT NULL AND _coord <> _owner AND _coord IS DISTINCT FROM _fifty AND EXISTS (
    SELECT 1 FROM public.brokers b JOIN public.profiles p ON p.broker_id = b.id
     WHERE b.id = _coord AND b.active IS TRUE AND b.archived_at IS NULL AND p.approved IS TRUE AND p.access_status = 'approved')
$$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_coordinator_ok(uuid, uuid, uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_coordinator_ok(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_coordinator_ok(uuid, uuid, uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_coordinator_ok(uuid, uuid, uuid) TO service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.legacy_uuid_array(_j jsonb)
RETURNS uuid[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(array_agg(x::uuid), ARRAY[]::uuid[]) FROM jsonb_array_elements_text(coalesce(_j, '[]'::jsonb)) x
$$;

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
     AND public.commercial_competence(s.sale_date) = public.commercial_competence(d)
   ORDER BY (s.sale_date = d) DESC, s.created_at LIMIT 1;
  IF FOUND THEN
    IF ex.commission_amount IS NULL AND comm IS NOT NULL THEN prev := prev || jsonb_build_object('commission_amount', NULL); changed := true; END IF;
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

  PERFORM set_config('eleve.legacy_import', 'on', true);
  INSERT INTO public.sales (id, broker_id, property_code, sale_value, sale_date, status, notes, created_at, updated_at, is_fifty, fifty_broker_id, commission_amount,
                            captor_broker_ids, manager_broker_ids, coordinator_broker_id, source_system, source_id, buyer_name)
  VALUES (nid, owner, r->>'code', val, d, (r->>'status')::public.sale_status, note, (r->>'created_at')::timestamptz, (r->>'created_at')::timestamptz,
          fifty IS NOT NULL, fifty, comm, captors, managers, coord, 'legado-pocketbase', lid, nullif(r->>'name', ''));
  PERFORM public.legacy_map_put('sale', lid, nid, _batch, 'inserted', h, NULL, jsonb_build_object('weak_candidate', weak IS NOT NULL));
  RETURN jsonb_build_object('action', 'inserted', 'weak', weak IS NOT NULL);
END $$;

-- ---------------------------------------------------------------- locação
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
     AND public.commercial_competence(x.contract_date) = public.commercial_competence(d)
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
  PERFORM set_config('eleve.legacy_import', 'on', true);
  INSERT INTO public.rentals (id, broker_id, property_code, rent_value, contract_date, status, administration, tenant_name, commission_amount, partner_broker_ids, captor_broker_ids,
                              manager_broker_ids, notes, created_by, source_system, source_id, created_at, updated_at)
  VALUES (nid, owner, r->>'code', val, d, r->>'status', r->>'administration', nullif(r->>'name', ''), NULL, partners, captors, managers, r->>'notes', NULL,
          'legado-pocketbase', lid, (r->>'created_at')::timestamptz, (r->>'created_at')::timestamptz);
  PERFORM public.legacy_map_put('rental', lid, nid, _batch, 'inserted', h, NULL, jsonb_build_object('weak_candidate', weak IS NOT NULL));
  RETURN jsonb_build_object('action', 'inserted', 'weak', weak IS NOT NULL);
END $$;

-- ---------------------------------------------------------------- lead em andamento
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
   WHERE l.owner_broker_id = owner AND l.source IS DISTINCT FROM 'legado' AND l.external_id IS DISTINCT FROM lid
     AND ((v_phone IS NOT NULL AND l.phone = v_phone) OR (v_email IS NOT NULL AND lower(l.email) = v_email)
          OR (public.legacy_norm(l.name) = public.legacy_norm(r->>'name') AND public.legacy_norm(r->>'name') IS NOT NULL))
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
          cardinality(fifty) > 0, fifty, (r->>'created_at')::timestamptz, (r->>'updated_at')::timestamptz, (r->>'updated_at')::timestamptz, now(), 'importação em andamento', NULL);
  PERFORM public.legacy_map_put('lead', lid, nid, _batch, 'inserted', h, NULL, jsonb_build_object('hold', true));
  RETURN jsonb_build_object('action', 'inserted');
END $$;

-- ---------------------------------------------------------------- histórico do lead (linha do tempo dos leads em andamento)
CREATE OR REPLACE FUNCTION public.legacy_imp_history(_batch uuid, r jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  lid text := r->>'legacy_id'; h text := r->>'source_hash'; target uuid; v_kind text; v_body text; v_at timestamptz := (r->>'occurred_at')::timestamptz;
BEGIN
  IF r->>'target' <> 'lead' THEN
    PERFORM public.legacy_map_put('history', lid, NULL, _batch, 'ignored', h, 'histórico de venda/locação preservado só nos registros da importação');
    RETURN jsonb_build_object('action', 'ignored', 'reason', 'histórico de venda/locação preservado só nos registros da importação');
  END IF;
  IF public.legacy_done('history', lid) THEN RETURN jsonb_build_object('action', 'ignored', 'reason', 'já importado'); END IF;
  SELECT m.new_id INTO target FROM public.legacy_import_map m WHERE m.entity = 'lead' AND m.legacy_id = r->>'lead_legacy_id' AND m.action IN ('inserted', 'merged', 'ignored');
  IF target IS NULL THEN
    PERFORM public.legacy_map_put('history', lid, NULL, _batch, 'quarantine', h, 'lead do histórico não foi importado');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'lead do histórico não foi importado');
  END IF;
  v_kind := CASE r->>'action' WHEN 'create' THEN 'created' WHEN 'move' THEN 'stage' ELSE 'note' END;
  v_body := '[Sistema anterior] ' || CASE r->>'action' WHEN 'create' THEN 'Lead criado' WHEN 'move' THEN 'Etapa: ' || coalesce(nullif(r->>'stage_from', ''), '—') || ' → ' || coalesce(nullif(r->>'stage_to', ''), '—') ELSE 'Atualização' END
          || CASE WHEN coalesce(r->>'summary', '') <> '' THEN '. ' || (r->>'summary') ELSE '' END;
  IF EXISTS (SELECT 1 FROM public.lead_activities a WHERE a.lead_id = target AND a.kind = v_kind AND a.occurred_at = v_at AND a.body = v_body) THEN
    PERFORM public.legacy_map_put('history', lid, target, _batch, 'ignored', h, 'evento já existia');
    RETURN jsonb_build_object('action', 'ignored', 'reason', 'evento já existia');
  END IF;
  INSERT INTO public.lead_activities (lead_id, kind, body, actor, occurred_at, created_at) VALUES (target, v_kind, v_body, NULL, v_at, v_at);
  PERFORM public.legacy_map_put('history', lid, target, _batch, 'inserted', h, NULL);
  RETURN jsonb_build_object('action', 'inserted');
END $$;

-- ---------------------------------------------------------------- lançamento financeiro (pertence só ao dono)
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
       AND (i.import_hash IS NULL OR i.import_hash <> r->>'import_hash') LIMIT 1;
  ELSE
    SELECT e.id INTO dup FROM public.personal_expenses e WHERE e.created_by = owner AND e.expense_date = d AND e.amount = v_amount AND public.legacy_norm(e.description) = public.legacy_norm(r->>'description')
       AND (e.import_hash IS NULL OR e.import_hash <> r->>'import_hash') LIMIT 1;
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

-- ---------------------------------------------------------------- registros preservados (contato, extras, histórico, premiações, divisão de comissão)
CREATE OR REPLACE FUNCTION public.legacy_imp_record(_batch uuid, r jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ent text := r->>'entity'; lid text := r->>'legacy_id'; owner uuid := nullif(r->>'owner', '')::uuid; ins int;
BEGIN
  INSERT INTO public.legacy_import_records (entity, legacy_id, batch_id, owner_broker_id, occurred_at, payload)
  VALUES (ent, lid, _batch, owner, nullif(r->>'occurred_at', '')::timestamptz, coalesce(r->'payload', '{}'::jsonb))
  ON CONFLICT (entity, legacy_id) DO NOTHING;
  GET DIAGNOSTICS ins = ROW_COUNT;
  IF ins = 0 THEN RETURN jsonb_build_object('action', 'ignored', 'reason', 'já preservado'); END IF;
  RETURN jsonb_build_object('action', 'inserted');
END $$;

-- ---------------------------------------------------------------- lote completo (uma transação)
CREATE OR REPLACE FUNCTION public.legacy_import_apply(_batch uuid, _rows jsonb, _rehearse boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET statement_timeout = '120s' SET lock_timeout = '10s' AS $$
DECLARE
  ent text; r jsonb; res jsonb; act text; reason text; v_counts jsonb := '{}'::jsonb; v_reasons jsonb := '{}'::jsonb; key text; cname text; held uuid[];
  fn text;
BEGIN
  IF _batch IS NULL THEN RAISE EXCEPTION 'Informe o lote.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('legacy_import', 0));
  PERFORM set_config('eleve.legacy_import', 'on', true);
  IF NOT EXISTS (SELECT 1 FROM public.legacy_import_batches WHERE id = _batch) THEN
    INSERT INTO public.legacy_import_batches (id, file_hash, label) VALUES (_batch, coalesce(_rows #>> '{meta,file_hash}', 'desconhecido'), coalesce(_rows #>> '{meta,label}', 'importação'));
  END IF;
  FOREACH ent IN ARRAY ARRAY['capture', 'sale', 'rental', 'lead', 'history', 'finance', 'record'] LOOP
    fn := 'legacy_imp_' || ent;
    FOR r IN SELECT x FROM jsonb_array_elements(coalesce(_rows -> ent, '[]'::jsonb)) x LOOP
      BEGIN
        EXECUTE format('SELECT public.%I($1, $2)', fn) INTO res USING _batch, r;
      EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS cname = CONSTRAINT_NAME;
        res := jsonb_build_object('action', 'quarantine', 'reason', 'erro ' || SQLSTATE || coalesce(' ' || nullif(cname, ''), ''));
        IF ent <> 'record' THEN
          PERFORM public.legacy_map_put(ent, coalesce(r->>'legacy_id', '?'), NULL, _batch, 'quarantine', r->>'source_hash', res->>'reason');
        END IF;
      END;
      act := res->>'action'; reason := coalesce(res->>'reason', '');
      key := ent || '.' || act;
      v_counts := jsonb_set(v_counts, ARRAY[key], to_jsonb(coalesce((v_counts->>key)::int, 0) + 1));
      IF act IN ('quarantine', 'ignored', 'merged') AND reason <> '' THEN
        key := ent || '.' || act || '.' || reason;
        v_reasons := jsonb_set(v_reasons, ARRAY[key], to_jsonb(coalesce((v_reasons->>key)::int, 0) + 1));
      END IF;
      IF ent = 'sale' OR ent = 'rental' THEN
        IF (res->>'weak')::boolean IS TRUE THEN v_counts := jsonb_set(v_counts, ARRAY[ent || '.weak_candidate'], to_jsonb(coalesce((v_counts->>(ent || '.weak_candidate'))::int, 0) + 1)); END IF;
      END IF;
    END LOOP;
  END LOOP;

  -- Libera os leads que entraram arquivados neste lote (UPDATE não dispara o aviso de novo lead).
  SELECT coalesce(array_agg(m.new_id), ARRAY[]::uuid[]) INTO held FROM public.legacy_import_map m
   WHERE m.entity = 'lead' AND m.batch_id = _batch AND m.action = 'inserted' AND coalesce((m.meta->>'hold')::boolean, false);
  UPDATE public.leads SET archived_at = NULL, archived_reason = NULL WHERE id = ANY (held) AND archived_reason = 'importação em andamento';
  UPDATE public.legacy_import_map SET meta = meta - 'hold' WHERE entity = 'lead' AND batch_id = _batch AND meta ? 'hold';

  UPDATE public.legacy_import_batches SET counts = coalesce(counts, '{}'::jsonb) || jsonb_build_object('last_apply', v_counts), finished_at = now(),
         status = CASE WHEN _rehearse THEN status ELSE 'applied' END WHERE id = _batch;
  IF _rehearse THEN
    -- Ensaio: tudo acima é desfeito. O resultado volta no DETAIL do erro (nada fica gravado).
    RAISE EXCEPTION 'ENSAIO_LEGADO' USING ERRCODE = 'P0099', DETAIL = jsonb_build_object('counts', v_counts, 'reasons', v_reasons)::text;
  END IF;
  RETURN jsonb_build_object('counts', v_counts, 'reasons', v_reasons);
END $$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_apply(uuid, jsonb, boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_import_apply(uuid, jsonb, boolean) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_apply(uuid, jsonb, boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_import_apply(uuid, jsonb, boolean) TO service_role'; END IF; END $g$;
REVOKE ALL ON FUNCTION public.legacy_imp_capture(uuid, jsonb), public.legacy_imp_sale(uuid, jsonb), public.legacy_imp_rental(uuid, jsonb), public.legacy_imp_lead(uuid, jsonb),
  public.legacy_imp_history(uuid, jsonb), public.legacy_imp_finance(uuid, jsonb), public.legacy_imp_record(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.legacy_imp_capture(uuid, jsonb), public.legacy_imp_sale(uuid, jsonb), public.legacy_imp_rental(uuid, jsonb), public.legacy_imp_lead(uuid, jsonb),
  public.legacy_imp_history(uuid, jsonb), public.legacy_imp_finance(uuid, jsonb), public.legacy_imp_record(uuid, jsonb) TO service_role;

-- ---------------------------------------------------------------- desfazer por lote (só o que o lote inseriu; mescla volta ao valor anterior)
CREATE OR REPLACE FUNCTION public.legacy_import_rollback(_batch uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET statement_timeout = '120s' AS $$
DECLARE m record; removed jsonb := '{}'::jsonb; n int; restored int := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('legacy_import', 0));
  PERFORM set_config('eleve.legacy_import', 'on', true);
  PERFORM set_config('eleve.capture_sync', 'on', true);
  -- inseridos (ordem inversa das dependências)
  DELETE FROM public.lead_activities a USING public.legacy_import_map h WHERE h.entity = 'history' AND h.batch_id = _batch AND h.action = 'inserted' AND a.lead_id = h.new_id AND a.body LIKE '[Sistema anterior]%';
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('history', n);
  DELETE FROM public.personal_incomes t USING public.legacy_import_map x WHERE x.entity = 'finance' AND x.batch_id = _batch AND x.action = 'inserted' AND t.id = x.new_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('finance_incomes', n);
  DELETE FROM public.personal_expenses t USING public.legacy_import_map x WHERE x.entity = 'finance' AND x.batch_id = _batch AND x.action = 'inserted' AND t.id = x.new_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('finance_expenses', n);
  DELETE FROM public.leads t USING public.legacy_import_map x WHERE x.entity = 'lead' AND x.batch_id = _batch AND x.action = 'inserted' AND t.id = x.new_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('leads', n);
  DELETE FROM public.rentals t USING public.legacy_import_map x WHERE x.entity = 'rental' AND x.batch_id = _batch AND x.action = 'inserted' AND t.id = x.new_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('rentals', n);
  DELETE FROM public.sales t USING public.legacy_import_map x WHERE x.entity = 'sale' AND x.batch_id = _batch AND x.action = 'inserted' AND t.id = x.new_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('sales', n);
  DELETE FROM public.property_captures t USING public.legacy_import_map x WHERE x.entity = 'capture' AND x.batch_id = _batch AND x.action = 'inserted' AND t.id = x.new_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('captures', n);
  DELETE FROM public.legacy_import_records WHERE batch_id = _batch;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('records', n);
  -- mesclados: devolve o valor anterior dos campos preenchidos pelo lote
  FOR m IN SELECT * FROM public.legacy_import_map WHERE batch_id = _batch AND action = 'merged' AND previous IS NOT NULL LOOP
    IF m.entity = 'capture' THEN
      UPDATE public.property_captures SET co_broker_ids = coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(m.previous->'co_broker_ids') x), ARRAY[]::uuid[]) WHERE id = m.new_id;
    ELSIF m.entity = 'sale' THEN
      UPDATE public.sales SET
        commission_amount = CASE WHEN m.previous ? 'commission_amount' THEN NULL ELSE commission_amount END,
        captor_broker_ids = CASE WHEN m.previous ? 'captor_broker_ids' THEN coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(m.previous->'captor_broker_ids') x), ARRAY[]::uuid[]) ELSE captor_broker_ids END,
        manager_broker_ids = CASE WHEN m.previous ? 'manager_broker_ids' THEN coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(m.previous->'manager_broker_ids') x), ARRAY[]::uuid[]) ELSE manager_broker_ids END,
        coordinator_broker_id = CASE WHEN m.previous ? 'coordinator_broker_id' THEN NULL ELSE coordinator_broker_id END,
        notes = CASE WHEN m.previous ? 'notes' THEN m.previous->>'notes' ELSE notes END
       WHERE id = m.new_id;
    ELSIF m.entity = 'rental' THEN
      UPDATE public.rentals SET
        captor_broker_ids = CASE WHEN m.previous ? 'captor_broker_ids' THEN coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(m.previous->'captor_broker_ids') x), ARRAY[]::uuid[]) ELSE captor_broker_ids END,
        manager_broker_ids = CASE WHEN m.previous ? 'manager_broker_ids' THEN coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(m.previous->'manager_broker_ids') x), ARRAY[]::uuid[]) ELSE manager_broker_ids END,
        partner_broker_ids = CASE WHEN m.previous ? 'partner_broker_ids' THEN coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(m.previous->'partner_broker_ids') x), ARRAY[]::uuid[]) ELSE partner_broker_ids END,
        administration = CASE WHEN m.previous ? 'administration' THEN NULL ELSE administration END,
        notes = CASE WHEN m.previous ? 'notes' THEN m.previous->>'notes' ELSE notes END
       WHERE id = m.new_id;
    ELSIF m.entity = 'lead' THEN
      UPDATE public.leads SET phone = CASE WHEN m.previous ? 'phone' THEN NULL ELSE phone END, email = CASE WHEN m.previous ? 'email' THEN NULL ELSE email END,
                              notes = CASE WHEN m.previous ? 'notes' THEN m.previous->>'notes' ELSE notes END WHERE id = m.new_id;
    END IF;
    restored := restored + 1;
  END LOOP;
  DELETE FROM public.legacy_import_map WHERE batch_id = _batch;
  UPDATE public.legacy_import_batches SET status = 'rolled_back', finished_at = now() WHERE id = _batch;
  RETURN jsonb_build_object('removed', removed, 'merged_restored', restored);
END $$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_rollback(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_import_rollback(uuid) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_rollback(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_import_rollback(uuid) TO service_role'; END IF; END $g$;

-- ---------------------------------------------------------------- consultas de conferência (só service_role; sem dado pessoal)
CREATE OR REPLACE FUNCTION public.legacy_import_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'map', coalesce((SELECT jsonb_object_agg(entity || '.' || action, n) FROM (SELECT entity, action, count(*) n FROM public.legacy_import_map GROUP BY 1, 2) t), '{}'::jsonb),
    'records', coalesce((SELECT jsonb_object_agg(entity, n) FROM (SELECT entity, count(*) n FROM public.legacy_import_records GROUP BY 1) t), '{}'::jsonb),
    'quarantine_reasons', coalesce((SELECT jsonb_object_agg(entity || ': ' || coalesce(reason, '?'), n) FROM (SELECT entity, reason, count(*) n FROM public.legacy_import_map WHERE action = 'quarantine' GROUP BY 1, 2) t), '{}'::jsonb),
    'batches', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'status', status, 'file_hash', left(file_hash, 12))) FROM public.legacy_import_batches), '[]'::jsonb));
$$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_status()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_import_status() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_status()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_import_status() TO service_role'; END IF; END $g$;

-- Totais por corretor do que foi importado (para conferir com o backup): negócios, valores, captações e financeiro.
CREATE OR REPLACE FUNCTION public.legacy_import_totals()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH s AS (SELECT s.broker_id b, count(*) n, round(sum(s.sale_value) * 100)::bigint v, coalesce(round(sum(s.commission_amount) * 100), 0)::bigint c
               FROM public.sales s JOIN public.legacy_import_map m ON m.entity = 'sale' AND m.new_id = s.id AND m.action = 'inserted' GROUP BY 1),
       r AS (SELECT x.broker_id b, count(*) n, round(sum(x.rent_value) * 100)::bigint v
               FROM public.rentals x JOIN public.legacy_import_map m ON m.entity = 'rental' AND m.new_id = x.id AND m.action = 'inserted' GROUP BY 1),
       c AS (SELECT p.broker_id b, count(*) n FROM public.property_captures p JOIN public.legacy_import_map m ON m.entity = 'capture' AND m.new_id = p.id AND m.action = 'inserted' GROUP BY 1),
       fi AS (SELECT t.created_by u, count(*) n, round(sum(t.amount) * 100)::bigint v FROM public.personal_incomes t JOIN public.legacy_import_map m ON m.entity = 'finance' AND m.new_id = t.id AND m.action = 'inserted' GROUP BY 1),
       fe AS (SELECT t.created_by u, count(*) n, round(sum(t.amount) * 100)::bigint v FROM public.personal_expenses t JOIN public.legacy_import_map m ON m.entity = 'finance' AND m.new_id = t.id AND m.action = 'inserted' GROUP BY 1)
  SELECT jsonb_build_object(
    'sales', coalesce((SELECT jsonb_object_agg(b, jsonb_build_object('n', n, 'cents', v, 'commission_cents', c)) FROM s), '{}'::jsonb),
    'rentals', coalesce((SELECT jsonb_object_agg(b, jsonb_build_object('n', n, 'cents', v)) FROM r), '{}'::jsonb),
    'captures', coalesce((SELECT jsonb_object_agg(b, n) FROM c), '{}'::jsonb),
    'incomes', coalesce((SELECT jsonb_object_agg(u, jsonb_build_object('n', n, 'cents', v)) FROM fi), '{}'::jsonb),
    'expenses', coalesce((SELECT jsonb_object_agg(u, jsonb_build_object('n', n, 'cents', v)) FROM fe), '{}'::jsonb));
$$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_totals()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_import_totals() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_totals()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_import_totals() TO service_role'; END IF; END $g$;

-- Auditoria de dono: registros importados sem dono certo (deve ser 0 em tudo).
CREATE OR REPLACE FUNCTION public.legacy_import_audit()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'sales_sem_dono', (SELECT count(*) FROM public.sales WHERE source_system = 'legado-pocketbase' AND broker_id IS NULL),
    'sales_dono_invalido', (SELECT count(*) FROM public.sales s WHERE s.source_system = 'legado-pocketbase' AND NOT EXISTS (SELECT 1 FROM public.brokers b WHERE b.id = s.broker_id)),
    'rentals_sem_dono', (SELECT count(*) FROM public.rentals WHERE source_system = 'legado-pocketbase' AND broker_id IS NULL),
    'captures_sem_dono', (SELECT count(*) FROM public.property_captures WHERE source_system = 'legado-pocketbase' AND broker_id IS NULL),
    'leads_sem_dono', (SELECT count(*) FROM public.leads WHERE source = ANY (ARRAY['legado']) AND owner_broker_id IS NULL) + (SELECT count(*) FROM public.leads WHERE 'legado' = ANY (tags) AND owner_broker_id IS NULL),
    'leads_ainda_arquivados_pela_importacao', (SELECT count(*) FROM public.leads WHERE archived_reason = 'importação em andamento'),
    'financeiro_sem_dono', (SELECT count(*) FROM public.personal_incomes WHERE import_hash IS NOT NULL AND created_by IS NULL) + (SELECT count(*) FROM public.personal_expenses WHERE import_hash IS NOT NULL AND created_by IS NULL),
    'map_inserido_sem_registro', (SELECT count(*) FROM public.legacy_import_map m WHERE m.action = 'inserted' AND m.entity IN ('sale', 'rental', 'capture', 'lead', 'finance')
        AND NOT EXISTS (SELECT 1 FROM public.sales WHERE id = m.new_id) AND NOT EXISTS (SELECT 1 FROM public.rentals WHERE id = m.new_id) AND NOT EXISTS (SELECT 1 FROM public.property_captures WHERE id = m.new_id)
        AND NOT EXISTS (SELECT 1 FROM public.leads WHERE id = m.new_id) AND NOT EXISTS (SELECT 1 FROM public.personal_incomes WHERE id = m.new_id) AND NOT EXISTS (SELECT 1 FROM public.personal_expenses WHERE id = m.new_id)),
    'activities_assigned_legado', (SELECT count(*) FROM public.lead_activities WHERE kind = 'assigned' AND body LIKE '[Sistema anterior]%'));
$$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_audit()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_import_audit() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_audit()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_import_audit() TO service_role'; END IF; END $g$;

-- Contagens das tabelas que registram aviso, mensagem, alarme ou tarefa: antes x depois da importação têm de ser iguais.
CREATE OR REPLACE FUNCTION public.legacy_import_side_effects()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'push_deliveries', (SELECT count(*) FROM public.push_deliveries),
    'push_subscriptions', (SELECT count(*) FROM public.push_subscriptions),
    'whatsapp_messages', (SELECT count(*) FROM public.whatsapp_messages),
    'whatsapp_conversations', (SELECT count(*) FROM public.whatsapp_conversations),
    'appointments', (SELECT count(*) FROM public.appointments),
    'lead_distribution_queue', (SELECT count(*) FROM public.lead_distribution_queue),
    'lead_distribution_audit', (SELECT count(*) FROM public.lead_distribution_audit),
    'sale_alert_acks', (SELECT count(*) FROM public.sale_alert_acks),
    'lead_activities_assigned', (SELECT count(*) FROM public.lead_activities WHERE kind = 'assigned'),
    'whatsapp_routing_events', (SELECT count(*) FROM public.whatsapp_routing_events),
    'nicole_unanswered_questions', (SELECT count(*) FROM public.nicole_unanswered_questions),
    'financial_payments', (SELECT count(*) FROM public.financial_payments),
    'ranking_prize_events', (SELECT count(*) FROM public.ranking_prize_events));
$$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_side_effects()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_import_side_effects() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_side_effects()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_import_side_effects() TO service_role'; END IF; END $g$;
