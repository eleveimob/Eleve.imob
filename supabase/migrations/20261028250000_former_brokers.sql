-- Ex-corretores: quem saiu da equipe some do cadastro, da roleta, das seleções e do login, mas o nome continua
-- nas vendas, captações e locações em que participou. O registro fica em brokers (mesmo id de antes, para os
-- vínculos e as comissões continuarem válidos), inativo, sem e-mail e marcado com archived_at.
ALTER TABLE public.brokers ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- Gustavo Santos e Suelem Bressane (28/10/2026): o gestor pediu para remover o acesso e o cadastro, mantendo o histórico.
INSERT INTO public.brokers (id, name, email, active, archived_at, role_title, source_system, source_id)
VALUES
  ('05982a35-280c-4722-a57d-31b8bf5ddde6', 'Gustavo Santos', NULL, false, now(), 'Ex-corretor', 'pocketbase_eleve', 'q8ftzc63o1ebvsb'),
  ('0d7bc120-033c-4467-8e63-34926ac362d0', 'Suelem Bressane', NULL, false, now(), 'Ex-corretor', 'pocketbase_eleve', '15yt6yygdnmv6my')
ON CONFLICT (id) DO UPDATE SET active = false, email = NULL, archived_at = coalesce(public.brokers.archived_at, now()), role_title = 'Ex-corretor';

-- Volta a participação deles nos registros, como estava antes da exclusão.
UPDATE public.sales SET captor_broker_ids = array_append(captor_broker_ids, '05982a35-280c-4722-a57d-31b8bf5ddde6'::uuid)
WHERE id IN ('30087d81-cec9-4d2a-9841-5f1c734620b8','9ec5f8a7-77f6-4dbb-92d3-4a1e868f8adf','71faf8d6-9c11-4710-8dcd-9fb52504f1be','ebeedd60-55c3-4edb-aad3-441ceeb9aa3b','8b3f5bef-37a9-4ceb-9ef5-5d21dbfc63ee','58d3c481-2a9a-4bb5-9b44-22b94f4527ff','3bd18555-fb5a-4f5d-8503-b42ec22e3a83','794e0491-ba0a-4a52-860b-e271886dc044')
  AND NOT ('05982a35-280c-4722-a57d-31b8bf5ddde6'::uuid = ANY(captor_broker_ids));
UPDATE public.sales SET seller_partner_ids = array_append(seller_partner_ids, '05982a35-280c-4722-a57d-31b8bf5ddde6'::uuid)
WHERE id IN ('5f7a5511-836b-4056-a75a-784f9badfc51','2b95292c-526a-4862-8f2e-155aa1d8659b')
  AND NOT ('05982a35-280c-4722-a57d-31b8bf5ddde6'::uuid = ANY(seller_partner_ids));
UPDATE public.sales SET captor_broker_ids = array_append(captor_broker_ids, '0d7bc120-033c-4467-8e63-34926ac362d0'::uuid)
WHERE id IN ('3f1aae2e-a089-4772-bf10-0c42bc4600cb','71faf8d6-9c11-4710-8dcd-9fb52504f1be','570e13f9-dea3-4d23-a1a6-21a25d01f0a0')
  AND NOT ('0d7bc120-033c-4467-8e63-34926ac362d0'::uuid = ANY(captor_broker_ids));
UPDATE public.property_captures SET co_broker_ids = array_append(coalesce(co_broker_ids, '{}'::uuid[]), '05982a35-280c-4722-a57d-31b8bf5ddde6'::uuid)
WHERE id IN ('e30113a0-967d-4052-920f-a5fa98cb8d4f','61123c23-a0c5-4563-9bb7-060944214612')
  AND NOT ('05982a35-280c-4722-a57d-31b8bf5ddde6'::uuid = ANY(coalesce(co_broker_ids, '{}'::uuid[])));
UPDATE public.rentals SET captor_broker_ids = array_append(captor_broker_ids, '05982a35-280c-4722-a57d-31b8bf5ddde6'::uuid)
WHERE id = '08c905e8-3622-41ad-b6fa-aadc3bda193e'
  AND NOT ('05982a35-280c-4722-a57d-31b8bf5ddde6'::uuid = ANY(captor_broker_ids));
