-- =====================================================================
-- ELEVE · SQL parte 5 — avisos de venda confirmados por usuário (pode rodar mais de uma vez)
--  O parabéns da venda assinada aparece uma única vez, em qualquer dispositivo.
-- Cole tudo no SQL Editor do Lovable Cloud e clique em Run.
-- =====================================================================

-- Avisos de venda já exibidos para cada usuário (vale para todos os dispositivos):
--  gestor: 'new' (nova venda); corretor: 'registered' (venda registrada) e 'signed' (venda assinada).
CREATE TABLE IF NOT EXISTS public.sale_alert_acks (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('new', 'registered', 'signed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, sale_id, kind)
);

ALTER TABLE public.sale_alert_acks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sale_alert_acks FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.sale_alert_acks TO authenticated;
GRANT ALL ON public.sale_alert_acks TO service_role;

DROP POLICY IF EXISTS "sale alert acks own" ON public.sale_alert_acks;
CREATE POLICY "sale alert acks own" ON public.sale_alert_acks
FOR ALL TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());
