-- ELEVE - STATUS "VOLTA JA" NA ROLETA
-- Execute TODO este script uma vez no SQL Editor do Lovable Cloud / Supabase.
-- Seguro para executar novamente.

-- O novo status representa um corretor que continua participando da roleta,
-- mas esta temporariamente indisponivel. Ele preserva sua posicao sorteada,
-- porem NAO pode ser considerado o proximo atendimento enquanto nao voltar
-- ao status PRESENTE.

ALTER TYPE public.attendance_status
  ADD VALUE IF NOT EXISTS 'back_soon';

-- Nenhuma funcao precisa ser recriada: update_attendance_status ja recebe
-- public.attendance_status como parametro e passa a aceitar o novo valor
-- automaticamente. A regra de elegibilidade (somente PRESENTE pode ser o
-- proximo atendimento) fica aplicada no painel interno e na Roleta Live.

SELECT
  'STATUS VOLTA JA INSTALADO' AS status,
  'back_soon' AS valor_interno,
  'somente PRESENTE pode ser proximo atendimento' AS regra;
