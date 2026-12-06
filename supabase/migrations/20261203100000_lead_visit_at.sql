-- Visita marcada no Controle de leads (data e hora). Aditivo; a visibilidade segue a RLS de public.leads.
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS visit_at timestamptz;
CREATE INDEX IF NOT EXISTS leads_visit_at_idx ON public.leads (visit_at) WHERE visit_at IS NOT NULL;
