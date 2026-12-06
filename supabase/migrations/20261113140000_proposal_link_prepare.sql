-- Link de proposta: contexto interno para a Edge Function montar o PDF e guardar os arquivos (SOMENTE service_role), e o prazo (meses) da proposta de locação.
-- O que o navegador do cliente recebe continua sendo só o mínimo (proposal_link_unlock). Idempotente.

CREATE OR REPLACE FUNCTION public.proposal_link_prepare(_token text, _cpf text, _code text, _ip text, _agent text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a record; l public.proposal_links; manager_name text; broker_name text; user_ids uuid[];
BEGIN
  SELECT * INTO a FROM public.proposal_link_authenticate(_token, _cpf, _code, _ip, _agent);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', CASE WHEN a._error = 'submitted' THEN 'Esta proposta já foi enviada.' ELSE a._error END); END IF;
  l := a._link;
  PERFORM public.proposal_link_log(l.id, 'authenticated', _ip, _agent, jsonb_build_object('method', a._method, 'step', 'envio'));
  SELECT btrim(b.name) INTO broker_name FROM public.brokers b WHERE b.id = l.broker_id;
  SELECT btrim(b.name) INTO manager_name FROM public.brokers b WHERE b.id = l.manager_broker_ids[1];
  -- Quem recebe o aviso: quem criou, o corretor responsável, os parceiros Fifty e os gerentes da equipe (contas aprovadas).
  SELECT coalesce(array_agg(DISTINCT p.id), '{}') INTO user_ids FROM public.profiles p
    WHERE p.approved IS TRUE AND p.access_status = 'approved'
      AND (p.id = l.created_by OR p.broker_id = l.broker_id OR p.broker_id = ANY (l.co_broker_ids) OR p.broker_id = ANY (l.manager_broker_ids));
  RETURN jsonb_build_object('ok', true, 'method', a._method, 'link', jsonb_build_object(
    'id', l.id, 'kind', l.kind, 'created_by', l.created_by, 'broker_id', l.broker_id, 'lead_id', l.lead_id,
    'property_code', l.property_code, 'property_address', l.property_address, 'asking_value', l.asking_value,
    'proponent_name', l.proponent_name, 'proponent_cpf', l.proponent_cpf, 'broker_name', broker_name, 'manager_name', manager_name, 'notify_user_ids', to_jsonb(user_ids)));
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_prepare(text, text, text, text, text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_prepare(text, text, text, text, text) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_prepare(text, text, text, text, text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_prepare(text, text, text, text, text) TO service_role'; END IF; END $g$;

-- 'term_months' (prazo em meses) entra nas chaves aceitas do formulário (proposta de locação). O resto da função é idêntico.
CREATE OR REPLACE FUNCTION public.proposal_link_clean_form(_form jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  person jsonb; second jsonb; offer jsonb; out jsonb; k text; addr jsonb;
  person_keys text[] := ARRAY['name', 'cpf', 'rg', 'birth_date', 'marital_status', 'nationality', 'profession', 'email', 'phone'];
  addr_keys text[] := ARRAY['street', 'number', 'complement', 'neighborhood', 'city', 'state', 'zip'];
  offer_keys text[] := ARRAY['value_words', 'payment_method', 'financing', 'fgts', 'deadline_days', 'term_months', 'valid_until', 'conditions_text', 'notes'];
  clean_person jsonb := '{}'::jsonb; clean_second jsonb := '{}'::jsonb; clean_offer jsonb := '{}'::jsonb; offered numeric; down numeric;
BEGIN
  IF jsonb_typeof(_form) <> 'object' THEN RAISE EXCEPTION 'Formulário inválido.'; END IF;
  person := coalesce(_form -> 'proponent', '{}'::jsonb); second := coalesce(_form -> 'second', '{}'::jsonb); offer := coalesce(_form -> 'offer', '{}'::jsonb);
  FOREACH k IN ARRAY person_keys LOOP IF person ? k THEN clean_person := clean_person || jsonb_build_object(k, left(btrim(person ->> k), CASE WHEN k = 'email' THEN 160 ELSE 120 END)); END IF; END LOOP;
  addr := coalesce(person -> 'address', '{}'::jsonb);
  clean_person := clean_person || jsonb_build_object('address', (SELECT coalesce(jsonb_object_agg(a, left(btrim(addr ->> a), 160)), '{}'::jsonb) FROM unnest(addr_keys) a WHERE addr ? a));
  FOREACH k IN ARRAY person_keys LOOP IF second ? k THEN clean_second := clean_second || jsonb_build_object(k, left(btrim(second ->> k), 120)); END IF; END LOOP;
  FOREACH k IN ARRAY offer_keys LOOP IF offer ? k THEN clean_offer := clean_offer || jsonb_build_object(k, left(btrim(offer ->> k), CASE WHEN k IN ('conditions_text', 'notes') THEN 3000 ELSE 200 END)); END IF; END LOOP;

  IF char_length(coalesce(clean_person ->> 'name', '')) < 3 THEN RAISE EXCEPTION 'Informe o nome completo do proponente.'; END IF;
  IF NOT public.esign_valid_cpf(clean_person ->> 'cpf') THEN RAISE EXCEPTION 'O CPF do proponente não é válido.'; END IF;
  IF coalesce(clean_person ->> 'email', '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Informe um e-mail válido.'; END IF;
  IF char_length(public.esign_digits(clean_person ->> 'phone')) NOT BETWEEN 10 AND 13 THEN RAISE EXCEPTION 'Informe um telefone com DDD.'; END IF;
  IF coalesce(clean_person -> 'address' ->> 'street', '') = '' OR coalesce(clean_person -> 'address' ->> 'city', '') = '' THEN RAISE EXCEPTION 'Informe o endereço do proponente.'; END IF;
  IF coalesce(clean_second ->> 'cpf', '') <> '' AND NOT public.esign_valid_cpf(clean_second ->> 'cpf') THEN RAISE EXCEPTION 'O CPF do cônjuge ou segundo proponente não é válido.'; END IF;

  BEGIN offered := (offer ->> 'value')::numeric; down := nullif(offer ->> 'down_payment', '')::numeric;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Valor da proposta inválido.'; END;
  IF offered IS NULL OR offered <= 0 OR offered >= 1e11 THEN RAISE EXCEPTION 'Informe o valor da proposta.'; END IF;
  IF down IS NOT NULL AND (down < 0 OR down > offered) THEN RAISE EXCEPTION 'A entrada não pode ser maior que o valor da proposta.'; END IF;
  clean_offer := clean_offer || jsonb_build_object('value', offered) || CASE WHEN down IS NOT NULL THEN jsonb_build_object('down_payment', down) ELSE '{}'::jsonb END;
  IF coalesce(clean_offer ->> 'payment_method', '') = '' THEN RAISE EXCEPTION 'Informe a forma de pagamento.'; END IF;
  IF coalesce(clean_offer ->> 'valid_until', '') <> '' AND (clean_offer ->> 'valid_until') !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Data de validade inválida.'; END IF;
  IF coalesce(_form -> 'consent' ->> 'lgpd', '') <> 'true' OR coalesce(_form -> 'consent' ->> 'method', '') <> 'true' THEN RAISE EXCEPTION 'É preciso aceitar o aviso de privacidade e o método de assinatura.'; END IF;

  out := jsonb_build_object('proponent', clean_person, 'second', clean_second, 'offer', clean_offer, 'consent', jsonb_build_object('lgpd', true, 'method', true));
  RETURN out;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_clean_form(jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_clean_form(jsonb) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_clean_form(jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_clean_form(jsonb) TO service_role'; END IF; END $g$;
