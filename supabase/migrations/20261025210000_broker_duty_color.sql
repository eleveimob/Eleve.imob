-- Cor de cada corretor na escala de plantões (escolhida pelo gestor). Vazio = cor automática da paleta.
ALTER TABLE public.broker_duty_prefs ADD COLUMN IF NOT EXISTS color text;
ALTER TABLE public.broker_duty_prefs DROP CONSTRAINT IF EXISTS broker_duty_prefs_color_hex;
ALTER TABLE public.broker_duty_prefs ADD CONSTRAINT broker_duty_prefs_color_hex CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$');
