-- Link de proposta: o cliente informa o imóvel quando o corretor não informou; o nome do cliente e o imóvel atualizam o link ao assinar; apagar link.
CREATE OR REPLACE FUNCTION public.proposal_link_clean_form(_form jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  person jsonb; second jsonb; offer jsonb; out jsonb; k text; addr jsonb;
  person_keys text[] := ARRAY['name', 'cpf', 'rg', 'birth_date', 'marital_status', 'nationality', 'profession', 'email', 'phone'];
  addr_keys text[] := ARRAY['street', 'number', 'complement', 'neighborhood', 'city', 'state', 'zip'];
  offer_keys text[] := ARRAY['value_words', 'payment_method', 'financing', 'fgts', 'deadline_days', 'term_months', 'valid_until', 'conditions_text', 'notes'];
  prop jsonb := '{}'::jsonb; clean_person jsonb := '{}'::jsonb; clean_second jsonb := '{}'::jsonb; clean_offer jsonb := '{}'::jsonb; offered numeric; down numeric;
BEGIN
  IF jsonb_typeof(_form) <> 'object' THEN RAISE EXCEPTION 'Formulário inválido.'; END IF;
  person := coalesce(_form -> 'proponent', '{}'::jsonb); second := coalesce(_form -> 'second', '{}'::jsonb); offer := coalesce(_form -> 'offer', '{}'::jsonb);
  FOREACH k IN ARRAY person_keys LOOP IF person ? k THEN clean_person := clean_person || jsonb_build_object(k, left(btrim(person ->> k), CASE WHEN k = 'email' THEN 160 ELSE 120 END)); END IF; END LOOP;
  addr := coalesce(person -> 'address', '{}'::jsonb);
  clean_person := clean_person || jsonb_build_object('address', (SELECT coalesce(jsonb_object_agg(a, left(btrim(addr ->> a), 160)), '{}'::jsonb) FROM unnest(addr_keys) a WHERE addr ? a));
  FOREACH k IN ARRAY person_keys LOOP IF second ? k THEN clean_second := clean_second || jsonb_build_object(k, left(btrim(second ->> k), 120)); END IF; END LOOP;
  FOREACH k IN ARRAY offer_keys LOOP IF offer ? k THEN clean_offer := clean_offer || jsonb_build_object(k, left(btrim(offer ->> k), CASE WHEN k IN ('conditions_text', 'notes') THEN 3000 ELSE 200 END)); END IF; END LOOP;

  IF jsonb_typeof(_form -> 'property') = 'object' THEN
    prop := jsonb_build_object('code', left(btrim(coalesce(_form -> 'property' ->> 'code', '')), 40), 'address', left(btrim(coalesce(_form -> 'property' ->> 'address', '')), 300));
  END IF;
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

  out := jsonb_build_object('property', prop, 'proponent', clean_person, 'second', clean_second, 'offer', clean_offer, 'consent', jsonb_build_object('lgpd', true, 'method', true));
  RETURN out;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_clean_form(jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_clean_form(jsonb) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_clean_form(jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_clean_form(jsonb) TO service_role'; END IF; END $g$;

CREATE OR REPLACE FUNCTION public.proposal_link_finish(
  _token text, _cpf text, _code text, _form jsonb, _protocol text, _signature_path text, _selfie_path text, _pdf_path text, _pdf_sha256 text, _seal_sha256 text,
  _signature_kind text, _ip text, _agent text, _submitted_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a record; l public.proposal_links; f jsonb; offer jsonb; pid uuid; terms text; proposal_status text := 'formalizada'; lead_path text; lead_moved boolean := false; eff_code text; eff_address text;
BEGIN
  SELECT * INTO a FROM public.proposal_link_authenticate(_token, _cpf, _code, _ip, _agent);
  IF a._error IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', CASE WHEN a._error = 'submitted' THEN 'Esta proposta já foi enviada.' ELSE a._error END); END IF;
  l := a._link;
  IF _protocol !~ '^PRP-[0-9]{6}-[0-9A-F]{6}$' THEN RAISE EXCEPTION 'Protocolo inválido.'; END IF;
  IF _pdf_sha256 !~ '^[0-9a-f]{64}$' OR _seal_sha256 !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Lacre inválido.'; END IF;
  IF coalesce(_signature_path, '') NOT LIKE l.id::text || '/%' OR coalesce(_selfie_path, '') NOT LIKE l.id::text || '/%' THEN RAISE EXCEPTION 'Arquivos da assinatura ausentes.'; END IF;
  IF l.broker_id IS NULL THEN RAISE EXCEPTION 'O corretor responsável deste link não existe mais.'; END IF;
  f := public.proposal_link_clean_form(_form);
  offer := f -> 'offer';
  -- O corretor pode ter deixado o imóvel em branco: vale o que o cliente informou no formulário.
  eff_code := coalesce(nullif(l.property_code, ''), nullif(f -> 'property' ->> 'code', ''));
  eff_address := coalesce(nullif(l.property_address, ''), nullif(f -> 'property' ->> 'address', ''));
  terms := left(concat_ws(E'\n',
    'Forma de pagamento: ' || (offer ->> 'payment_method'),
    CASE WHEN coalesce(offer ->> 'financing', '') <> '' THEN 'Financiamento: ' || (offer ->> 'financing') END,
    CASE WHEN coalesce(offer ->> 'fgts', '') <> '' THEN 'FGTS: ' || (offer ->> 'fgts') END,
    CASE WHEN coalesce(offer ->> 'deadline_days', '') <> '' THEN 'Prazo para pagamento/escritura: ' || (offer ->> 'deadline_days') END,
    nullif(offer ->> 'conditions_text', '')), 3000);

  INSERT INTO public.proposal_link_submissions (link_id, protocol, form, signature_path, selfie_path, pdf_path, pdf_sha256, seal_sha256, signature_kind, auth_method, signature_level, ip, user_agent, submitted_at)
  VALUES (l.id, _protocol, f, _signature_path, _selfie_path, _pdf_path, _pdf_sha256, _seal_sha256, left(_signature_kind, 20), a._method, 'simple', left(_ip, 80), left(_agent, 300), coalesce(_submitted_at, now()));

  INSERT INTO public.purchase_proposals (broker_id, created_by, property_code, property_address, buyer_name, asking_value, offered_value, down_payment, payment_terms,
                                         proposal_date, valid_until, status, notes, attachment_path, attachment_name, is_fifty, fifty_broker_id, lead_id, manager_broker_ids)
  VALUES (l.broker_id, l.created_by, eff_code, eff_address, f -> 'proponent' ->> 'name', l.asking_value, (offer ->> 'value')::numeric, (offer ->> 'down_payment')::numeric, terms,
          (coalesce(_submitted_at, now()) AT TIME ZONE 'America/Sao_Paulo')::date, nullif(offer ->> 'valid_until', '')::date, proposal_status,
          left('Proposta enviada pelo cliente por link (protocolo ' || _protocol || ').' || coalesce(E'\n' || nullif(offer ->> 'notes', ''), ''), 2000),
          _pdf_path, 'Proposta assinada ' || _protocol || '.pdf', coalesce(array_length(l.co_broker_ids, 1), 0) > 0, l.co_broker_ids[1], l.lead_id, l.manager_broker_ids)
  RETURNING id INTO pid;

  UPDATE public.proposal_links SET status = 'submitted', submitted_at = coalesce(_submitted_at, now()), proposal_id = pid,
    proponent_name = left(f -> 'proponent' ->> 'name', 160), property_code = eff_code, property_address = eff_address WHERE id = l.id;
  PERFORM public.proposal_link_log(l.id, 'form_submitted', _ip, _agent, jsonb_build_object('protocol', _protocol));
  PERFORM public.proposal_link_log(l.id, 'selfie_captured', _ip, _agent, '{}'::jsonb);
  PERFORM public.proposal_link_log(l.id, 'signed', _ip, _agent, jsonb_build_object('signature_kind', left(_signature_kind, 20), 'pdf_sha256', _pdf_sha256, 'seal_sha256', _seal_sha256));

  -- O lead de origem recebe a proposta assinada como documento e avança para "Proposta". Se algo recusar, a proposta continua criada.
  IF l.lead_id IS NOT NULL THEN
    BEGIN
      lead_path := l.created_by::text || '/' || l.lead_id::text || '/proposta-assinada-' || _protocol || '.pdf';
      PERFORM set_config('eleve.proposal_link_finish', 'on', true);
      INSERT INTO public.lead_documents (lead_id, kind, storage_path, file_name, uploaded_by)
      VALUES (l.lead_id, 'proposal', lead_path, left('Proposta assinada ' || _protocol || '.pdf', 200), l.created_by);
      UPDATE public.leads SET stage = 'proposal', proposal_status = 'formalizada' WHERE id = l.lead_id AND stage IN ('new', 'contacted', 'visit');
      INSERT INTO public.lead_activities (lead_id, kind, body, actor) VALUES (l.lead_id, 'proposal_sent', left('Cliente preencheu e assinou a proposta pelo link (protocolo ' || _protocol || ').', 2000), NULL);
      lead_moved := true;
    EXCEPTION WHEN others THEN lead_moved := false;
    END;
    PERFORM set_config('eleve.proposal_link_finish', 'off', true);
  END IF;
  RETURN jsonb_build_object('ok', true, 'protocol', _protocol, 'proposal_id', pid, 'link_id', l.id, 'broker_id', l.broker_id, 'created_by', l.created_by,
                            'property_code', eff_code, 'proponent_name', f -> 'proponent' ->> 'name', 'co_broker_ids', l.co_broker_ids, 'manager_broker_ids', l.manager_broker_ids,
                            'lead_id', l.lead_id, 'lead_document_path', CASE WHEN lead_moved THEN lead_path END);
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_finish(text, text, text, jsonb, text, text, text, text, text, text, text, text, text, timestamptz) TO service_role'; END IF; END $g$;

-- Apagar um link (e, em cascata, a submissão e a trilha dele). Quem pode gerir o link: criador, responsável e Gestor.
-- A proposta já criada em Propostas e o PDF dela NÃO são apagados; isso se faz na tela de Propostas.
CREATE OR REPLACE FUNCTION public.delete_proposal_link(_link_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l public.proposal_links;
BEGIN
  SELECT * INTO l FROM public.proposal_links WHERE id = _link_id FOR UPDATE;
  IF NOT FOUND OR NOT public.proposal_link_can_manage(l) THEN RAISE EXCEPTION 'Link não encontrado.' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.proposal_links WHERE id = l.id;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.delete_proposal_link(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.delete_proposal_link(uuid) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.delete_proposal_link(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.delete_proposal_link(uuid) TO authenticated'; END IF; END $g$;

-- Selfie e assinatura (bucket privado) saem junto: quem gere o link pode removê-los antes de apagar o link.
DROP POLICY IF EXISTS proposal_link_files_delete ON storage.objects;
CREATE POLICY proposal_link_files_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'proposal-link-files' AND EXISTS (
    SELECT 1 FROM public.proposal_links l WHERE l.id::text = (storage.foldername(name))[1] AND public.proposal_link_can_manage(l)));
