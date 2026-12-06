-- Privacidade (nov/2026): lead pertence ao corretor responsável. Só ele e o Gestor (que administra a distribuição) enxergam.
-- Gerente, Secretária, Jurídico e outros corretores NÃO veem leads, nem o que pertence ao lead (documentos, atividades,
-- conversas de WhatsApp, perfil de estilo, fila de distribuição). Os acessos de "modo desenvolvedor" aos dados pessoais também saem.
-- Idempotente. Veja docs/PRIVACIDADE_DADOS.md.

-- 1) Matriz de perfis: tira leads (gerente e secretária) e WhatsApp ligado a leads (gerente e jurídico).
DELETE FROM public.rbac_role_pages WHERE role = 'gerente' AND page_key = 'leads';
DELETE FROM public.rbac_role_pages WHERE role = 'gerente' AND page_key = 'whatsapp';
DELETE FROM public.rbac_role_pages WHERE role = 'administrativo' AND page_key = 'leads';
DELETE FROM public.rbac_role_pages WHERE role = 'juridico' AND page_key = 'whatsapp';

-- 2) O gerente deixa de ler e alterar leads da equipe.
DROP POLICY IF EXISTS eleve_team_leads_read ON public.leads;
DROP POLICY IF EXISTS eleve_team_leads_write ON public.leads;

-- 3) "Diretor de leads" passa a ser SÓ o Gestor (antes incluía a Secretária); a fila de distribuição também (antes incluía o Gerente).
CREATE OR REPLACE FUNCTION public.eleve_leads_director() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce(public.is_admin(), false);
$$;
CREATE OR REPLACE FUNCTION public.eleve_sees_lead_distribution() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce(public.eleve_leads_director(), false);
$$;

-- 4) Perfil de estilo do corretor (nasce das conversas dos leads): dono e Gestor.
DROP POLICY IF EXISTS "style profile: own or director" ON public.broker_style_profiles;
CREATE POLICY "style profile: own or director" ON public.broker_style_profiles FOR SELECT TO authenticated
  USING (broker_id = (SELECT public.eleve_my_broker_id()) OR (SELECT public.eleve_leads_director()));

CREATE OR REPLACE FUNCTION public.save_broker_style_profile(_broker_id uuid, _metrics jsonb, _samples text[], _messages integer, _conversations integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE clean text[];
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Sessão expirada. Entre novamente.'; END IF;
  IF _broker_id IS NULL THEN RAISE EXCEPTION 'Corretor não informado.'; END IF;
  IF NOT (_broker_id = public.eleve_my_broker_id() OR public.eleve_leads_director()) THEN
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

-- 5) "Modo desenvolvedor" não lê mais lead, conversa nem financeiro pessoal de ninguém.
DROP POLICY IF EXISTS developer_mode_read ON public.lead_activities;
DROP POLICY IF EXISTS developer_mode_read ON public.whatsapp_messages;
DROP POLICY IF EXISTS developer_mode_all ON public.personal_expenses;
DROP POLICY IF EXISTS developer_mode_all ON public.personal_incomes;
DROP POLICY IF EXISTS developer_mode_all ON public.assistant_memory;
DROP POLICY IF EXISTS developer_mode_all ON public.appointments;
