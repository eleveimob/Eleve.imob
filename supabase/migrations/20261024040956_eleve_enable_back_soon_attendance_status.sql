-- A tela de Roleta Tablet possui o estado "Volta já" (back_soon).
-- O enum legado o rejeitava, impedindo atualização.
ALTER TYPE public.attendance_status ADD VALUE IF NOT EXISTS 'back_soon';
