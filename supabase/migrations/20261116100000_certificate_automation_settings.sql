-- Interruptor do gestor para a emissão DIRETA de certidões nos portais (tribunais trabalhistas). Desligado = o sistema não tenta o portal;
-- o fluxo manual (emitir no portal oficial e anexar o PDF) continua. A função certificate-fetch lê a chave 'labor_portals' (erro de leitura = desligado).
CREATE TABLE IF NOT EXISTS public.certificate_automation_settings (
  key text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  note text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.certificate_automation_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.certificate_automation_settings FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.certificate_automation_settings TO authenticated;
GRANT ALL ON public.certificate_automation_settings TO service_role;

DROP POLICY IF EXISTS certificate_automation_settings_read ON public.certificate_automation_settings;
CREATE POLICY certificate_automation_settings_read ON public.certificate_automation_settings FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS certificate_automation_settings_update ON public.certificate_automation_settings;
CREATE POLICY certificate_automation_settings_update ON public.certificate_automation_settings FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

INSERT INTO public.certificate_automation_settings (key, enabled, note)
VALUES ('labor_portals', true, 'Emissão direta nos portais do TST, TRT-2 e TRT-15 (leitura de captcha por IA). Desligue se um portal reclamar ou o captcha mudar.')
ON CONFLICT (key) DO NOTHING;
