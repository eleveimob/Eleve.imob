-- Conversas com a Nicole (WhatsApp): arquivar (reversível, some da lista) e excluir (apaga a conversa e as mensagens; o lead, se houver, continua).
-- Quem pode: exatamente quem já enxerga a conversa (gestor nas sem lead ou de lead sem dono; corretor nas dos seus leads). As mensagens saem junto (ON DELETE CASCADE).
ALTER TABLE public.whatsapp_conversations ADD COLUMN IF NOT EXISTS archived_at timestamptz;

GRANT UPDATE (archived_at) ON public.whatsapp_conversations TO authenticated;
GRANT DELETE ON public.whatsapp_conversations TO authenticated;

DROP POLICY IF EXISTS "conversas whatsapp: excluir" ON public.whatsapp_conversations;
CREATE POLICY "conversas whatsapp: excluir" ON public.whatsapp_conversations FOR DELETE TO authenticated
  USING ((lead_id IS NULL AND public.is_admin((SELECT auth.uid())))
      OR (lead_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = whatsapp_conversations.lead_id)));
