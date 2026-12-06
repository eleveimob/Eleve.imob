-- ELEVE - ANEXO DO CONTRATO NA VENDA
-- Execute TODO este script no SQL Editor do Lovable Cloud. Idempotente: seguro para rodar de novo.

-- ANEXO DO CONTRATO NA VENDA
-- O contrato enviado no smart scan fica guardado (privado) e ligado à venda.
-- Quem vê: o gestor, quem enviou o arquivo e o(s) corretor(es) da própria venda.

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS contract_path text,
  ADD COLUMN IF NOT EXISTS contract_name text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'sale-contracts',
  'sale-contracts',
  false,
  26214400,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Caminho do arquivo: <id do usuário que enviou>/<id da venda>/<nome>

DROP POLICY IF EXISTS "sale contracts insert own folder" ON storage.objects;
CREATE POLICY "sale contracts insert own folder" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'sale-contracts'
  AND (public.is_admin() OR (storage.foldername(name))[1] = auth.uid()::text)
);

DROP POLICY IF EXISTS "sale contracts read" ON storage.objects;
CREATE POLICY "sale contracts read" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'sale-contracts'
  AND (
    public.is_admin()
    OR (storage.foldername(name))[1] = auth.uid()::text
    -- a regra de acesso da própria tabela de vendas decide o que cada corretor enxerga
    OR EXISTS (SELECT 1 FROM public.sales s WHERE s.contract_path = storage.objects.name)
  )
);

DROP POLICY IF EXISTS "sale contracts delete" ON storage.objects;
CREATE POLICY "sale contracts delete" ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'sale-contracts'
  AND (public.is_admin() OR (storage.foldername(name))[1] = auth.uid()::text)
);
