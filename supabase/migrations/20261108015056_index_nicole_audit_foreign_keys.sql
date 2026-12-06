CREATE INDEX IF NOT EXISTS nicole_feedback_created_by_idx ON public.nicole_feedback (created_by);
CREATE INDEX IF NOT EXISTS nicole_feedback_reviewed_by_idx ON public.nicole_feedback (reviewed_by);
CREATE INDEX IF NOT EXISTS whatsapp_routing_events_actor_idx ON public.whatsapp_routing_events (actor);
