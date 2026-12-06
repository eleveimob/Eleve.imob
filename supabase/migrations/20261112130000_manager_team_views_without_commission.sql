-- Privacidade (nov/2026): o gerente enxerga os RESULTADOS comerciais da equipe (vendas e locações), nunca as comissões.
-- Antes, a política "eleve_team_sales_read" / "eleve_team_rentals_read" dava ao gerente a linha inteira de sales/rentals da equipe,
-- inclusive commission_amount, commission_pct e commission_due_date (a base dos recebíveis dos corretores).
-- Agora o gerente lê a equipe só por estas visões, que não têm as colunas de comissão nem o vínculo com leads. As visões
-- rodam com o dono (por isso passam do RLS da tabela) e o filtro da equipe é refeito dentro delas; security_barrier impede vazar
-- linha por funções do usuário. Gestor, secretária (contas a pagar), jurídico e o próprio corretor seguem lendo as tabelas como antes.
-- Idempotente.

DROP POLICY IF EXISTS eleve_team_sales_read ON public.sales;
DROP POLICY IF EXISTS eleve_team_rentals_read ON public.rentals;

CREATE OR REPLACE VIEW public.team_sales WITH (security_barrier = true) AS
SELECT s.id, s.broker_id, s.property_code, s.sale_value, s.sale_date, s.status, s.notes, s.created_at, s.updated_at,
       s.is_fifty, s.fifty_broker_id, s.contract_path, s.contract_name, s.seller_name, s.buyer_name, s.property_address,
       s.seller_partner_ids, s.captor_broker_ids, s.manager_broker_ids, s.source_system, s.source_id,
       s.cancel_reason, s.cancelled_at, s.cancelled_by, s.distrato_date, s.coordinator_broker_id, s.proposal_date,
       s.coordinator_name_snapshot, s.capture_id, s.coordinator_overridden, s.coordinator_override_reason
FROM public.sales s
WHERE public.eleve_is_team_manager('sales')
  AND (s.broker_id = ANY (public.eleve_team_broker_ids()) OR s.fifty_broker_id = ANY (public.eleve_team_broker_ids()));

CREATE OR REPLACE VIEW public.team_rentals WITH (security_barrier = true) AS
SELECT r.id, r.broker_id, r.property_code, r.rent_value, r.contract_date, r.status, r.administration, r.tenant_name,
       r.partner_broker_ids, r.captor_broker_ids, r.manager_broker_ids, r.notes, r.created_by, r.source_system, r.source_id,
       r.created_at, r.updated_at, r.captor_self, r.contract_path, r.contract_name
FROM public.rentals r
WHERE public.eleve_is_team_manager('sales')
  AND r.broker_id = ANY (public.eleve_team_broker_ids());

REVOKE ALL ON public.team_sales, public.team_rentals FROM PUBLIC, anon;
GRANT SELECT ON public.team_sales, public.team_rentals TO authenticated;
COMMENT ON VIEW public.team_sales IS 'Vendas da equipe do gerente SEM comissão. Visão com dono (sem RLS) de propósito; o filtro está na própria visão. docs/PRIVACIDADE_DADOS.md';
COMMENT ON VIEW public.team_rentals IS 'Locações da equipe do gerente SEM comissão. Visão com dono (sem RLS) de propósito; o filtro está na própria visão. docs/PRIVACIDADE_DADOS.md';
