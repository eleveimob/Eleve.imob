CREATE TABLE IF NOT EXISTS public.whatsapp_routing_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('human_owned','inbound_coalesced','bot_response_attempted','bot_response_blocked','status_changed','status_reenabled','non_text_ignored','status_unavailable','closed_by_optout')),
  source text NOT NULL CHECK (source IN ('system','human','bot')),
  actor uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  from_status text,
  to_status text,
  detail text CHECK (detail IS NULL OR char_length(detail) <= 120),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS whatsapp_routing_events_conv_idx ON public.whatsapp_routing_events (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_routing_events_event_idx ON public.whatsapp_routing_events (event, created_at DESC);
ALTER TABLE public.whatsapp_routing_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS whatsapp_routing_events_select_gestor ON public.whatsapp_routing_events;
CREATE POLICY whatsapp_routing_events_select_gestor ON public.whatsapp_routing_events FOR SELECT TO authenticated
  USING (public.eleve_is_gestor());
REVOKE ALL ON public.whatsapp_routing_events FROM anon, PUBLIC;
GRANT SELECT ON public.whatsapp_routing_events TO authenticated;

CREATE OR REPLACE FUNCTION public.log_whatsapp_status_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE who uuid := auth.uid(); src text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  src := CASE WHEN who IS NOT NULL THEN 'human' ELSE 'system' END;
  INSERT INTO public.whatsapp_routing_events (conversation_id, event, source, actor, from_status, to_status)
  VALUES (NEW.id, 'status_changed', src, who, OLD.status, NEW.status);
  IF NEW.status = 'bot' AND OLD.status IN ('human','closed') THEN
    INSERT INTO public.whatsapp_routing_events (conversation_id, event, source, actor, from_status, to_status)
    VALUES (NEW.id, 'status_reenabled', src, who, OLD.status, NEW.status);
  END IF;
  RETURN NEW;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.log_whatsapp_status_change()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.log_whatsapp_status_change() FROM anon, authenticated, PUBLIC'; END IF; END $g$;
DROP TRIGGER IF EXISTS whatsapp_conversations_status_audit ON public.whatsapp_conversations;
CREATE TRIGGER whatsapp_conversations_status_audit AFTER UPDATE OF status ON public.whatsapp_conversations
  FOR EACH ROW EXECUTE FUNCTION public.log_whatsapp_status_change();

CREATE OR REPLACE FUNCTION public.whatsapp_unanswered_conversations(p_minutes integer DEFAULT 30)
RETURNS TABLE (conversation_id uuid, contact_name text, status text, last_inbound_at timestamptz, minutes_waiting integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.eleve_is_gestor() THEN
    RAISE EXCEPTION 'apenas gestor' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.id, c.contact_name, c.status, c.last_inbound_at,
         (extract(epoch FROM (now() - c.last_inbound_at)) / 60)::integer
  FROM public.whatsapp_conversations c
  WHERE c.status IN ('bot','human')
    AND c.last_inbound_at IS NOT NULL
    AND c.last_inbound_at > now() - interval '24 hours'
    AND c.last_inbound_at < now() - make_interval(mins => greatest(1, least(coalesce(p_minutes, 30), 1440)))
    AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages o WHERE o.conversation_id = c.id AND o.direction = 'out' AND o.created_at >= c.last_inbound_at)
    AND NOT EXISTS (SELECT 1 FROM (SELECT i.body FROM public.whatsapp_messages i WHERE i.conversation_id = c.id AND i.direction = 'in' ORDER BY i.created_at DESC LIMIT 1) l WHERE l.body ~ '^\[.*\]$')
  ORDER BY c.last_inbound_at;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.whatsapp_unanswered_conversations(integer)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.whatsapp_unanswered_conversations(integer) FROM anon, PUBLIC'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.whatsapp_unanswered_conversations(integer)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.whatsapp_unanswered_conversations(integer) TO authenticated'; END IF; END $g$;
NOTIFY pgrst, 'reload schema';
