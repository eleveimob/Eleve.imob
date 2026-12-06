-- O app anexa PDF/imagem/Word às propostas no bucket proposal-files, mas ele não existia no
-- banco de produção (a migration 20261019100000 entrou só como marcador de importação).
-- Sem o bucket, salvar uma proposta com anexo falhava.
-- Caminho do arquivo: <id do usuário>/<id da proposta>/<nome>.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'proposal-files', 'proposal-files', false, 26214400,
  ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Grava na própria pasta (gestor em qualquer pasta), apenas conta aprovada.
DROP POLICY IF EXISTS "eleve_proposal_files_insert" ON storage.objects;
CREATE POLICY "eleve_proposal_files_insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'proposal-files'
  AND (
    public.is_admin()
    OR (
      (storage.foldername(name))[1] = (SELECT auth.uid())::text
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid()) AND p.approved AND p.access_status = 'approved'
      )
    )
  )
);

-- Lê o que enviou, ou o anexo de uma proposta que já é visível para ele pelas regras de
-- propostas (gerente atribuído, cargos com a página liberada). O EXISTS respeita a RLS.
DROP POLICY IF EXISTS "eleve_proposal_files_read" ON storage.objects;
CREATE POLICY "eleve_proposal_files_read" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'proposal-files'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR EXISTS (SELECT 1 FROM public.purchase_proposals p WHERE p.attachment_path = storage.objects.name)
  )
);

DROP POLICY IF EXISTS "eleve_proposal_files_delete" ON storage.objects;
CREATE POLICY "eleve_proposal_files_delete" ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'proposal-files'
  AND (public.is_admin() OR (storage.foldername(name))[1] = (SELECT auth.uid())::text)
);
