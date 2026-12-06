-- Link de proposta: endurecimento apontado na revisão. Idempotente (CREATE OR REPLACE); não altera migrações anteriores.
--  1) O limite de eventos da trilha NUNCA derruba o envio: passado o teto, o evento comum é descartado em silêncio e só os eventos essenciais
--     (criação, envio, selfie, assinatura, cancelamento, reenvio) têm uma folga extra. Antes, o 201º evento levantava exceção e desfazia a conclusão da proposta.
--  2) Datas do formulário (nascimento e validade da proposta) precisam existir de verdade (aaaa-mm-dd; 30/02 e afins são recusados).

CREATE OR REPLACE FUNCTION public.proposal_link_events_chain()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE prev text; n integer; essential boolean; lim integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.link_id::text, 0));
  SELECT count(*) INTO n FROM public.proposal_link_events e WHERE e.link_id = NEW.link_id;
  essential := NEW.event IN ('created', 'form_submitted', 'selfie_captured', 'signed', 'cancelled', 'reissued');
  -- Não levanta exceção: quem registra o evento (ex.: a conclusão da proposta) não pode falhar por causa do teto da trilha.
  lim := CASE WHEN essential THEN 260 ELSE 200 END;
  IF n >= lim THEN RETURN NULL; END IF;
  SELECT e.hash INTO prev FROM public.proposal_link_events e WHERE e.link_id = NEW.link_id ORDER BY e.id DESC LIMIT 1;
  NEW.prev_hash := coalesce(prev, '');
  NEW.created_at := coalesce(NEW.created_at, now());
  NEW.meta := coalesce(NEW.meta, '{}'::jsonb);
  NEW.hash := public.esign_sha256(NEW.prev_hash || '|' || NEW.link_id::text || '|' || NEW.event || '|' ||
    to_char(NEW.created_at AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || NEW.meta::text || '|' || coalesce(NEW.ip, ''));
  RETURN NEW;
END;
$$;

-- Data aaaa-mm-dd que existe no calendário.
CREATE OR REPLACE FUNCTION public.proposal_link_valid_date(_value text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  IF _value IS NULL OR _value !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN false; END IF;
  RETURN to_char(_value::date, 'YYYY-MM-DD') = _value;
EXCEPTION WHEN others THEN RETURN false;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_valid_date(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_valid_date(text) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_valid_date(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_valid_date(text) TO service_role'; END IF; END $g$;

-- Igual à versão de 20261113140000, mais a validação das datas (nascimento do proponente e do segundo, validade da proposta).
-- STABLE (e não IMMUTABLE) porque a data de nascimento é comparada com o dia de hoje.
CREATE OR REPLACE FUNCTION public.proposal_link_clean_form(_form jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  person jsonb; second jsonb; offer jsonb; out jsonb; k text; addr jsonb;
  person_keys text[] := ARRAY['name', 'cpf', 'rg', 'birth_date', 'marital_status', 'nationality', 'profession', 'email', 'phone'];
  addr_keys text[] := ARRAY['street', 'number', 'complement', 'neighborhood', 'city', 'state', 'zip'];
  offer_keys text[] := ARRAY['value_words', 'payment_method', 'financing', 'fgts', 'deadline_days', 'term_months', 'valid_until', 'conditions_text', 'notes'];
  clean_person jsonb := '{}'::jsonb; clean_second jsonb := '{}'::jsonb; clean_offer jsonb := '{}'::jsonb; offered numeric; down numeric;
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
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
  IF coalesce(clean_person ->> 'birth_date', '') <> '' AND (NOT public.proposal_link_valid_date(clean_person ->> 'birth_date')
     OR (clean_person ->> 'birth_date')::date > today OR (clean_person ->> 'birth_date')::date < date '1900-01-01') THEN RAISE EXCEPTION 'Data de nascimento inválida.'; END IF;
  IF coalesce(clean_second ->> 'birth_date', '') <> '' AND (NOT public.proposal_link_valid_date(clean_second ->> 'birth_date')
     OR (clean_second ->> 'birth_date')::date > today OR (clean_second ->> 'birth_date')::date < date '1900-01-01') THEN RAISE EXCEPTION 'Data de nascimento do segundo proponente inválida.'; END IF;

  BEGIN offered := (offer ->> 'value')::numeric; down := nullif(offer ->> 'down_payment', '')::numeric;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Valor da proposta inválido.'; END;
  IF offered IS NULL OR offered <= 0 OR offered >= 1e11 THEN RAISE EXCEPTION 'Informe o valor da proposta.'; END IF;
  IF down IS NOT NULL AND (down < 0 OR down > offered) THEN RAISE EXCEPTION 'A entrada não pode ser maior que o valor da proposta.'; END IF;
  clean_offer := clean_offer || jsonb_build_object('value', offered) || CASE WHEN down IS NOT NULL THEN jsonb_build_object('down_payment', down) ELSE '{}'::jsonb END;
  IF coalesce(clean_offer ->> 'payment_method', '') = '' THEN RAISE EXCEPTION 'Informe a forma de pagamento.'; END IF;
  IF coalesce(clean_offer ->> 'valid_until', '') <> '' AND NOT public.proposal_link_valid_date(clean_offer ->> 'valid_until') THEN RAISE EXCEPTION 'Data de validade inválida.'; END IF;
  IF coalesce(_form -> 'consent' ->> 'lgpd', '') <> 'true' OR coalesce(_form -> 'consent' ->> 'method', '') <> 'true' THEN RAISE EXCEPTION 'É preciso aceitar o aviso de privacidade e o método de assinatura.'; END IF;

  out := jsonb_build_object('proponent', clean_person, 'second', clean_second, 'offer', clean_offer, 'consent', jsonb_build_object('lgpd', true, 'method', true));
  RETURN out;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_clean_form(jsonb)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.proposal_link_clean_form(jsonb) FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.proposal_link_clean_form(jsonb)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.proposal_link_clean_form(jsonb) TO service_role'; END IF; END $g$;
