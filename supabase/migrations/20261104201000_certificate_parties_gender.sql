-- Gênero da pessoa física do dossiê de certidões (dado de apoio da ficha; aditivo e idempotente).
ALTER TABLE public.certificate_parties ADD COLUMN IF NOT EXISTS gender text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'certificate_parties_gender_check') THEN
    ALTER TABLE public.certificate_parties ADD CONSTRAINT certificate_parties_gender_check CHECK (gender IS NULL OR gender IN ('M', 'F'));
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
