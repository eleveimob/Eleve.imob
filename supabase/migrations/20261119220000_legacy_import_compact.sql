-- Transporte compacto da importação (lotes pequenos pelo MCP do Supabase): tabela de donos por código curto, decodificador e histórico
-- que descobre sozinho se o lead virou lead, venda ou locação. Só service_role. A tabela de donos guarda só ids (nunca e-mail ou hash).

CREATE TABLE IF NOT EXISTS public.legacy_import_usermap (
  code text PRIMARY KEY,
  legacy_id text NOT NULL UNIQUE,
  user_id uuid,
  broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL
);
ALTER TABLE public.legacy_import_usermap ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.legacy_import_usermap FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.legacy_import_usermap TO service_role;

CREATE OR REPLACE FUNCTION public.legacy_bc(_c text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT broker_id FROM public.legacy_import_usermap WHERE code = nullif(_c, '')
$$;
CREATE OR REPLACE FUNCTION public.legacy_uc(_c text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT user_id FROM public.legacy_import_usermap WHERE code = nullif(_c, '')
$$;
CREATE OR REPLACE FUNCTION public.legacy_ts(_e text) RETURNS timestamptz LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN nullif(_e, '') IS NULL THEN NULL ELSE to_timestamp(_e::bigint) END
$$;
CREATE OR REPLACE FUNCTION public.legacy_bcs(_csv text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(public.legacy_bc(x)) FILTER (WHERE public.legacy_bc(x) IS NOT NULL), '[]'::jsonb) FROM unnest(string_to_array(nullif(_csv, ''), ',')) x
$$;
REVOKE ALL ON FUNCTION public.legacy_bc(text), public.legacy_uc(text), public.legacy_ts(text), public.legacy_bcs(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.legacy_bc(text), public.legacy_uc(text), public.legacy_ts(text), public.legacy_bcs(text) TO service_role;

-- Inverso de src/lib/legacyImport/compact.ts: arrays em posição fixa -> objetos que as funções legacy_imp_* já entendem.
CREATE OR REPLACE FUNCTION public.legacy_decode(_d jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE ns uuid := '6f1d2a0e-7c58-4b1e-9a3f-2d4c8e5b7a10'; rows jsonb;
BEGIN
  rows := jsonb_build_object(
    'capture', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'legacy_id', e->>0, 'new_id', extensions.uuid_generate_v5(ns, 'capture:' || (e->>0)), 'code', e->>1, 'owner', public.legacy_bc(e->>2), 'brokers', public.legacy_bcs(e->>3),
      'unmapped_brokers', (e->>4)::int, 'captured_at', e->>5, 'created_at', public.legacy_ts(e->>6), 'validated', (e->>7) = '1', 'date_estimated', (e->>8) = '1',
      'return_note', e->>9, 'source_hash', encode(extensions.digest(e::text, 'sha256'), 'hex')) ORDER BY o) FROM jsonb_array_elements(coalesce(_d->'c', '[]'::jsonb)) WITH ORDINALITY t(e, o)), '[]'::jsonb),
    'sale', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'legacy_id', e->>0, 'new_id', extensions.uuid_generate_v5(ns, 'sale:' || (e->>0)), 'code', 'LEG-V-' || upper(left(extensions.uuid_generate_v5(ns, 'sale:' || (e->>0))::text, 8)),
      'owner', public.legacy_bc(e->>1), 'name', e->>2, 'value', e->>3, 'date', e->>4, 'created_at', public.legacy_ts(e->>5),
      'status', CASE e->>6 WHEN 's' THEN 'signed' ELSE 'pending_signature' END, 'commission', nullif(e->>7, ''), 'fifty', public.legacy_bc(e->>8),
      'captors', public.legacy_bcs(e->>9), 'managers', public.legacy_bcs(e->>10), 'coordinator', public.legacy_bc(e->>11), 'premio', nullif(e->>12, ''), 'notes', e->>13,
      'source_hash', encode(extensions.digest(e::text, 'sha256'), 'hex')) ORDER BY o) FROM jsonb_array_elements(coalesce(_d->'s', '[]'::jsonb)) WITH ORDINALITY t(e, o)), '[]'::jsonb),
    'rental', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'legacy_id', e->>0, 'new_id', extensions.uuid_generate_v5(ns, 'rental:' || (e->>0)), 'code', 'LEG-L-' || upper(left(extensions.uuid_generate_v5(ns, 'rental:' || (e->>0))::text, 8)),
      'owner', public.legacy_bc(e->>1), 'name', e->>2, 'rent', e->>3, 'administration', nullif(e->>4, ''), 'date', e->>5, 'created_at', public.legacy_ts(e->>6),
      'status', CASE e->>7 WHEN 's' THEN 'signed' ELSE 'pending_signature' END, 'partners', public.legacy_bcs(e->>8), 'captors', public.legacy_bcs(e->>9),
      'managers', public.legacy_bcs(e->>10), 'notes', e->>11, 'source_hash', encode(extensions.digest(e::text, 'sha256'), 'hex')) ORDER BY o) FROM jsonb_array_elements(coalesce(_d->'t', '[]'::jsonb)) WITH ORDINALITY t(e, o)), '[]'::jsonb),
    'lead', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'legacy_id', e->>0, 'new_id', extensions.uuid_generate_v5(ns, 'lead:' || (e->>0)), 'owner', public.legacy_bc(e->>1), 'name', e->>2, 'phone', nullif(e->>3, ''), 'email', nullif(e->>4, ''),
      'source', e->>5, 'transaction', CASE e->>6 WHEN 'a' THEN 'aluguel' ELSE 'venda' END, 'stage', e->>7, 'notes', e->>8, 'fifty', public.legacy_bcs(e->>9),
      'created_at', public.legacy_ts(e->>10), 'updated_at', public.legacy_ts(e->>11), 'stage_original', e->>12, 'source_original', e->>13, 'info', e->>14,
      'source_hash', encode(extensions.digest(e::text, 'sha256'), 'hex')) ORDER BY o) FROM jsonb_array_elements(coalesce(_d->'l', '[]'::jsonb)) WITH ORDINALITY t(e, o)), '[]'::jsonb),
    'history', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'legacy_id', 'h' || md5(g->>0 || '|' || it::text), 'lead_legacy_id', g->>0, 'owner', public.legacy_bc(g->>1),
      'action', CASE it->>0 WHEN 'c' THEN 'create' WHEN 'm' THEN 'move' ELSE 'update' END, 'stage_from', it->>1, 'stage_to', it->>2, 'summary', it->>3,
      'occurred_at', public.legacy_ts(it->>4), 'source_hash', encode(extensions.digest(g->>0 || '|' || it::text, 'sha256'), 'hex')) ORDER BY go, io)
      FROM jsonb_array_elements(coalesce(_d->'h', '[]'::jsonb)) WITH ORDINALITY gt(g, go), jsonb_array_elements(g->2) WITH ORDINALITY itt(it, io)), '[]'::jsonb),
    'finance', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'legacy_id', e->>0, 'owner_user', public.legacy_uc(e->>1), 'kind', CASE e->>2 WHEN 'i' THEN 'income' ELSE 'expense' END, 'date', nullif(e->>3, ''),
      'status', CASE e->>4 WHEN 'p' THEN 'paid' ELSE 'pending' END, 'paid_date', nullif(e->>5, ''), 'category', e->>6, 'description', e->>7, 'notes', e->>8,
      'amount', nullif(e->>9, ''), 'created_at', public.legacy_ts(e->>10), 'import_hash', left(encode(extensions.digest('finance:' || (e->>0), 'sha256'), 'hex'), 32),
      'source_hash', encode(extensions.digest(e::text, 'sha256'), 'hex')) ORDER BY o) FROM jsonb_array_elements(coalesce(_d->'f', '[]'::jsonb)) WITH ORDINALITY t(e, o)), '[]'::jsonb),
    'record', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'entity', e->>0, 'legacy_id', e->>1, 'owner', public.legacy_bc(e->>2), 'occurred_at', public.legacy_ts(e->>3), 'payload', e->4) ORDER BY o)
      FROM jsonb_array_elements(coalesce(_d->'k', '[]'::jsonb)) WITH ORDINALITY t(e, o)), '[]'::jsonb),
    'meta', coalesce(_d->'meta', '{}'::jsonb));
  RETURN rows;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_decode(jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_decode(jsonb) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_decode(jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_decode(jsonb) TO service_role'; END IF; END $g$;

-- Histórico: descobre se o lead virou lead (linha do tempo), venda ou locação (preservado nos registros da importação, com o dono certo).
CREATE OR REPLACE FUNCTION public.legacy_imp_history(_batch uuid, r jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  lid text := r->>'legacy_id'; h text := r->>'source_hash'; target uuid; ent2 text; act text; v_kind text; v_body text; v_at timestamptz := (r->>'occurred_at')::timestamptz;
BEGIN
  IF public.legacy_done('history', lid) THEN RETURN jsonb_build_object('action', 'ignored', 'reason', 'já importado'); END IF;
  SELECT m.entity, m.new_id, m.action INTO ent2, target, act FROM public.legacy_import_map m
   WHERE m.legacy_id = r->>'lead_legacy_id' AND m.entity IN ('lead', 'sale', 'rental') LIMIT 1;
  IF NOT FOUND OR act = 'quarantine' THEN
    PERFORM public.legacy_map_put('history', lid, NULL, _batch, 'quarantine', h, 'lead do histórico não foi importado');
    RETURN jsonb_build_object('action', 'quarantine', 'reason', 'lead do histórico não foi importado');
  END IF;
  IF ent2 <> 'lead' THEN
    INSERT INTO public.legacy_import_records (entity, legacy_id, batch_id, owner_broker_id, occurred_at, payload)
    VALUES ('lead_history', lid, _batch, nullif(r->>'owner', '')::uuid, v_at,
            jsonb_build_object('lead_legacy_id', r->>'lead_legacy_id', 'target', ent2, 'action', r->>'action', 'stage_from', r->>'stage_from', 'stage_to', r->>'stage_to', 'summary', r->>'summary'))
    ON CONFLICT (entity, legacy_id) DO NOTHING;
    PERFORM public.legacy_map_put('history', lid, target, _batch, 'ignored', h, 'histórico de venda/locação preservado só nos registros da importação');
    RETURN jsonb_build_object('action', 'ignored', 'reason', 'histórico de venda/locação preservado só nos registros da importação');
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
DO $g$ BEGIN IF to_regprocedure('public.legacy_imp_history(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_imp_history(uuid, jsonb) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_imp_history(uuid, jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_imp_history(uuid, jsonb) TO service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.legacy_import_apply_c(_batch uuid, _d jsonb, _rehearse boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.legacy_import_apply(_batch, public.legacy_decode(_d), _rehearse)
$$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_apply_c(uuid, jsonb, boolean)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.legacy_import_apply_c(uuid, jsonb, boolean) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.legacy_import_apply_c(uuid, jsonb, boolean)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.legacy_import_apply_c(uuid, jsonb, boolean) TO service_role'; END IF; END $g$;
