-- Correção da revisão independente sobre team_sales / team_rentals (migração 20261112130000):
-- 1) as visões eram atualizáveis e o papel authenticated tinha INSERT/UPDATE/DELETE por privilégio padrão: agora só SELECT;
-- 2) saem o contrato anexado (o storage depende de ler a tabela sales) e os campos que permitem recalcular a comissão
--    (captador, gerência, captor_self); 3) entram as participações como parceiro, que o resultado da equipe já credita.
-- Idempotente.
DROP VIEW IF EXISTS public.team_sales;
DROP VIEW IF EXISTS public.team_rentals;

CREATE VIEW public.team_sales WITH (security_barrier = true) AS
SELECT s.id, s.broker_id, s.property_code, s.sale_value, s.sale_date, s.status, s.notes, s.created_at, s.updated_at,
       s.is_fifty, s.fifty_broker_id, s.seller_name, s.buyer_name, s.property_address, s.seller_partner_ids,
       s.source_system, s.source_id, s.cancel_reason, s.cancelled_at, s.distrato_date, s.proposal_date, s.capture_id
FROM public.sales s
WHERE public.eleve_is_team_manager('sales')
  AND (s.broker_id = ANY (public.eleve_team_broker_ids()) OR s.fifty_broker_id = ANY (public.eleve_team_broker_ids())
       OR s.seller_partner_ids && public.eleve_team_broker_ids());

CREATE VIEW public.team_rentals WITH (security_barrier = true) AS
SELECT r.id, r.broker_id, r.property_code, r.rent_value, r.contract_date, r.status, r.administration, r.tenant_name,
       r.partner_broker_ids, r.notes, r.source_system, r.source_id, r.created_at, r.updated_at
FROM public.rentals r
WHERE public.eleve_is_team_manager('sales')
  AND (r.broker_id = ANY (public.eleve_team_broker_ids()) OR r.partner_broker_ids && public.eleve_team_broker_ids());

REVOKE ALL ON public.team_sales, public.team_rentals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_sales, public.team_rentals TO authenticated;
COMMENT ON VIEW public.team_sales IS 'Vendas da equipe do gerente SEM comissão e SEM contrato. Somente leitura. docs/PRIVACIDADE_DADOS.md';
COMMENT ON VIEW public.team_rentals IS 'Locações da equipe do gerente SEM comissão e SEM contrato. Somente leitura. docs/PRIVACIDADE_DADOS.md';

-- Mensagens de recusa sem a Secretária (ela deixou de direcionar leads).
-- (as funções assign_leads e distribute_nicole_lead seguem iguais; só o texto antigo menciona a Secretária)
