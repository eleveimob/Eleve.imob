-- Smart scan passa a aceitar documentos do Word (.docx) como anexo de contratos e propostas.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
  'image/webp'
]
WHERE id IN ('sale-contracts', 'proposal-files');
