-- Perfil de estilo de escrita por corretor, agregado das conversas de WhatsApp que ele subiu nos leads. Guarda SÓ métricas
-- (tamanho, formalidade, emoji, abreviações…) e trechos curtos das mensagens do PRÓPRIO corretor, já mascarados no navegador
-- (sem nome do cliente, telefone, e-mail, link ou CPF). Cada corretor vê o seu; gestor e quem direciona leads veem todos. Idempotente.
CREATE TABLE IF NOT EXISTS public.broker_style_profiles (
  broker_id uuid PRIMARY KEY REFERENCES public.brokers(id) ON DELETE CASCADE,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  samples text[] NOT NULL DEFAULT '{}'::text[],
  messages integer NOT NULL DEFAULT 0 CHECK (messages >= 0),
  conversations integer NOT NULL DEFAULT 0 CHECK (conversations >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT broker_style_profiles_samples_check CHECK (cardinality(samples) <= 8),
  CONSTRAINT broker_style_profiles_metrics_check CHECK (pg_column_size(metrics) <= 4000)
);
ALTER TABLE public.broker_style_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.broker_style_profiles FROM anon;

DROP POLICY IF EXISTS "style profile: own or director" ON public.broker_style_profiles;
CREATE POLICY "style profile: own or director" ON public.broker_style_profiles FOR SELECT TO authenticated
  USING (broker_id = (SELECT public.eleve_my_broker_id()) OR (SELECT public.eleve_leads_director()) OR (SELECT public.eleve_manages_broker(broker_id)));

-- Escrita só pela função: valida tamanho dos trechos e quem pode gravar para quem.
CREATE OR REPLACE FUNCTION public.save_broker_style_profile(_broker_id uuid, _metrics jsonb, _samples text[], _messages integer, _conversations integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE clean text[];
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Sessão expirada. Entre novamente.'; END IF;
  IF _broker_id IS NULL THEN RAISE EXCEPTION 'Corretor não informado.'; END IF;
  IF NOT (_broker_id = public.eleve_my_broker_id() OR public.eleve_leads_director() OR public.eleve_manages_broker(_broker_id)) THEN
    RAISE EXCEPTION 'Sem permissão para gravar o perfil de estilo deste corretor.' USING ERRCODE = '42501';
  END IF;
  IF pg_column_size(coalesce(_metrics, '{}'::jsonb)) > 4000 THEN RAISE EXCEPTION 'Perfil grande demais.'; END IF;
  SELECT coalesce(array_agg(left(btrim(s), 240)), '{}'::text[]) INTO clean
    FROM unnest(coalesce(_samples, '{}'::text[])) WITH ORDINALITY AS u(s, n)
    WHERE btrim(s) <> '' AND n <= 8;
  INSERT INTO public.broker_style_profiles (broker_id, metrics, samples, messages, conversations, updated_at, updated_by)
  VALUES (_broker_id, coalesce(_metrics, '{}'::jsonb), clean, greatest(0, coalesce(_messages, 0)), greatest(0, coalesce(_conversations, 0)), now(), (SELECT auth.uid()))
  ON CONFLICT (broker_id) DO UPDATE SET metrics = EXCLUDED.metrics, samples = EXCLUDED.samples, messages = EXCLUDED.messages, conversations = EXCLUDED.conversations, updated_at = now(), updated_by = EXCLUDED.updated_by;
END;
$$;
DO $g$ BEGIN IF to_regprocedure('public.save_broker_style_profile(uuid, jsonb, text[], integer, integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.save_broker_style_profile(uuid, jsonb, text[], integer, integer) FROM PUBLIC, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.save_broker_style_profile(uuid, jsonb, text[], integer, integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.save_broker_style_profile(uuid, jsonb, text[], integer, integer) TO authenticated'; END IF; END $g$;

NOTIFY pgrst, 'reload schema';
