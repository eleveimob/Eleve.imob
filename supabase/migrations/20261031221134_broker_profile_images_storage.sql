-- Avatares de corretores vêm de uma migração administrativa. O bucket é
-- público somente para leitura, pois as fotos já são exibidas nos rankings e
-- telas internas; nenhuma política concede upload ao cliente.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'broker-profile-images',
  'broker-profile-images',
  true,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
