-- Roda em produção com ROLLBACK (dados 100% fictícios; nada fica gravado). Prova, no banco real, que a importação do sistema legado:
--  insere, mescla só vazio, ignora o que já existe, põe em quarentena o que não tem dono certo, é idempotente (2ª execução = 0 alterações),
--  não dispara efeito colateral e desfaz por lote. Termina com a linha "IMPORTACAO LEGADA OK".
BEGIN;
DO $$
DECLARE
  d jsonb := $j${"c":[["fx-cap-001","FX0001","03","03,04,05",0,"2026-03-10","1773100000",1,0,""],["fx-cap-002","FX0002","","03",0,"2026-03-11","1773100000",1,0,""],["fx-cap-003","FX0003","03","03",0,"2026-03-12","1773100000",0,0,"devolvida?"],["fx-cap-004","FX0001","04","04,03",1,"2026-03-13","1773100000",1,1,""],["fx-cap-005","FX0005","05","05",0,"0005-05-05","1773100000",1,1,""]],"s":[["fx-sale-001","03","Cliente Ficticio Um","500000.00","2026-10-06","1773100000","s","15000.00","04","05","03","","1500.50","Importado do sistema anterior. Origem: Site. Etapa original: won."],["fx-sale-002","04","Cliente Ficticio Dois","350000.00","2026-12-09","1790000000","p","","","","","","","Importado do sistema anterior. Data de fechamento no futuro: revisar."],["fx-sale-003","","Cliente Sem Dono","100000.00","2026-10-07","1773100000","s","","","","","","","Importado do sistema anterior."],["fx-sale-004","03","Cliente Ficticio Tres","0.00","2026-10-08","1773100000","s","","","","","","","Importado do sistema anterior. Valor zero."]],"t":[["fx-rent-001","03","Inquilino Ficticio Um","2500.00","com","2026-10-06","1773100000","s","04","05","03","Importado do sistema anterior. Locação."],["fx-rent-002","05","Inquilino Ficticio Dois","0.00","sem","2026-10-09","1773100000","p","","","","Importado do sistema anterior. Valor zero."]],"l":[["fx-lead-001","03","Lead Ficticio Um","12999990000","lead1@example.com","site","a","new","Notas fictícias do lead.","04","1773100000","1773100000","new","Website","Importado do sistema anterior."],["fx-lead-002","04","Lead Ficticio Dois","","","outro","v","lost","","","1773100000","1773100000","lost","Marte","Importado do sistema anterior."]],"f":[["fx-fin-001","03","e","2026-10-30","p","2026-10-30","gifts","Presente fictício","Importado do sistema anterior. Categoria original: Mimos.","150.50","1773100000"],["fx-fin-002","03","e","2027-02-10","n","","other","Parcela fictícia futura","Importado do sistema anterior. Previsto.","99.00","1773100000"],["fx-fin-003","04","i","2026-08-15","p","2026-08-15","commission","Receita fictícia","Importado do sistema anterior.","800.00","1773100000"],["fx-fin-004","","e","2026-11-01","p","2026-11-01","other","Sem dono","Importado do sistema anterior.","10.00","1773100000"],["fx-fin-005","03","e","2026-11-02","p","2026-11-02","categoria-invalida","Linha com erro","Importado do sistema anterior.","20.00","1773100000"],["fx-fin-006","03","e","2026-11-03","p","2026-11-03","other","Valor zero","Importado do sistema anterior.","0.00","1773100000"]],"h":[["fx-lead-001","03",[["c","","new","Lead criado em Novo.","1773100000"],["m","new","contacted","Movido de Novo para Contatado.","1773100100"]]],["fx-sale-001","03",[["c","","won","Lead criado em Fechado Ganho.","1773100200"],["u","won","won","Validação: Não → Sim","1773100300"]]],["fx-fantasma","03",[["u","","","Lead que não existe","1773100400"]]]],"k":[["lead_contact","fx-sale-001","03","1773100000",{"phone":"12999990000","email":"cliente@example.com","notes":"texto fictício"}],["award","fx-award-001","03","1773100000",{"type":"vendas","month":10,"year":2026,"award_value":500,"has_winner":true}],["commission_split","fx-split-001","","1773100000",{"corretor":40,"captador":10}]],"meta":{"file_hash":"fixture-fx","label":"fixture sintética"}}$j$::jsonb;
  b uuid := '99999999-9999-4999-8999-999999999999';
  before jsonb; r1 jsonb; r2 jsonb; n int; snap1 text; snap2 text; audit jsonb; rb jsonb;
BEGIN
  before := public.legacy_import_side_effects();
  r1 := public.legacy_import_apply_c(b, d, false);
  snap1 := (SELECT string_agg(entity || action || count(*)::text, ',' ORDER BY entity, action) FROM (SELECT entity, action, count(*) FROM public.legacy_import_map WHERE batch_id = b GROUP BY 1, 2) t);
  -- contagens da 1ª execução (o que existe de fato)
  IF (r1->'counts'->>'capture.inserted')::int <> 2 THEN RAISE EXCEPTION 'FALHA capturas inseridas: %', r1->'counts'; END IF;
  IF (r1->'counts'->>'capture.ignored')::int <> 1 THEN RAISE EXCEPTION 'FALHA captura repetida deveria ser ignorada: %', r1->'counts'; END IF;
  IF (r1->'counts'->>'sale.inserted')::int <> 3 OR (r1->'counts'->>'sale.quarantine')::int <> 1 THEN RAISE EXCEPTION 'FALHA vendas: %', r1->'counts'; END IF;
  IF (r1->'counts'->>'rental.inserted')::int <> 2 THEN RAISE EXCEPTION 'FALHA locações: %', r1->'counts'; END IF;
  IF (r1->'counts'->>'lead.inserted')::int <> 2 THEN RAISE EXCEPTION 'FALHA leads: %', r1->'counts'; END IF;
  IF (r1->'counts'->>'finance.inserted')::int <> 3 THEN RAISE EXCEPTION 'FALHA financeiro (receita e despesas): %', r1->'counts'; END IF;
  IF (r1->'counts'->>'history.inserted')::int <> 2 OR (r1->'counts'->>'history.quarantine')::int <> 1 THEN RAISE EXCEPTION 'FALHA histórico: %', r1->'counts'; END IF;
  -- regras de dados
  IF NOT EXISTS (SELECT 1 FROM public.sales WHERE source_system = 'legado-pocketbase' AND source_id = 'fx-sale-001' AND is_fifty AND fifty_broker_id = public.legacy_bc('04') AND broker_id = public.legacy_bc('03')
                  AND status = 'signed' AND commission_amount = 15000 AND sale_date = DATE '2026-10-06' AND created_at <= TIMESTAMPTZ '2026-10-28 23:59:59+00') THEN RAISE EXCEPTION 'FALHA venda Fifty'; END IF;
  IF EXISTS (SELECT 1 FROM public.sales WHERE source_system = 'legado-pocketbase' AND created_at > TIMESTAMPTZ '2026-10-28 23:59:59+00') THEN RAISE EXCEPTION 'FALHA: venda importada com created_at depois do corte de avisos'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.rentals WHERE source_system = 'legado-pocketbase' AND source_id = 'fx-rent-001' AND status = 'signed' AND commission_amount IS NULL AND administration = 'com') THEN RAISE EXCEPTION 'FALHA locação assinada sem contrato (marca de importação)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.property_captures WHERE source_system = 'legado-pocketbase' AND source_id = 'fx-cap-001' AND approval_status = 'approved' AND is_fifty AND cardinality(co_broker_ids) = 1) THEN RAISE EXCEPTION 'FALHA captação com 3 corretores'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.property_captures WHERE source_system = 'legado-pocketbase' AND source_id = 'fx-cap-005' AND captured_at = DATE '0005-05-05') THEN RAISE EXCEPTION 'FALHA data absurda deve ser preservada (o transformador é quem estima)'; END IF;
  IF EXISTS (SELECT 1 FROM public.leads WHERE 'legado' = ANY (tags) AND archived_at IS NOT NULL AND archived_reason IS DISTINCT FROM 'legado') THEN RAISE EXCEPTION 'FALHA: lead importado continuou arquivado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.personal_incomes WHERE import_hash IS NOT NULL AND created_by = public.legacy_uc('04') AND amount = 800 AND status = 'paid') THEN RAISE EXCEPTION 'FALHA receita pessoal'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.personal_expenses WHERE import_hash IS NOT NULL AND created_by = public.legacy_uc('03') AND status = 'pending' AND paid_date IS NULL AND expense_date = DATE '2027-02-10') THEN RAISE EXCEPTION 'FALHA despesa futura deve ficar pendente'; END IF;
  -- sem efeito colateral
  IF public.legacy_import_side_effects() IS DISTINCT FROM before THEN RAISE EXCEPTION 'FALHA: a importação mexeu em aviso/mensagem/alarme/tarefa: % x %', before, public.legacy_import_side_effects(); END IF;
  -- idempotência: 2ª execução não insere nem altera nada
  r2 := public.legacy_import_apply_c(b, d, false);
  snap2 := (SELECT string_agg(entity || action || count(*)::text, ',' ORDER BY entity, action) FROM (SELECT entity, action, count(*) FROM public.legacy_import_map WHERE batch_id = b GROUP BY 1, 2) t);
  IF coalesce((r2->'counts'->>'capture.inserted')::int, 0) + coalesce((r2->'counts'->>'sale.inserted')::int, 0) + coalesce((r2->'counts'->>'rental.inserted')::int, 0)
     + coalesce((r2->'counts'->>'lead.inserted')::int, 0) + coalesce((r2->'counts'->>'finance.inserted')::int, 0) + coalesce((r2->'counts'->>'history.inserted')::int, 0) <> 0 THEN
    RAISE EXCEPTION 'FALHA: a 2ª execução inseriu algo: %', r2->'counts';
  END IF;
  IF (SELECT count(*) FROM public.sales WHERE source_system = 'legado-pocketbase') <> 3 OR (SELECT count(*) FROM public.rentals WHERE source_system = 'legado-pocketbase') <> 2
     OR (SELECT count(*) FROM public.property_captures WHERE source_system = 'legado-pocketbase') <> 2 THEN RAISE EXCEPTION 'FALHA: contagem mudou na 2ª execução'; END IF;
  -- auditoria de dono
  audit := public.legacy_import_audit();
  IF (SELECT count(*) FROM jsonb_each_text(audit) WHERE key <> 'activities_assigned_legado' AND value::int <> 0) <> 0 THEN RAISE EXCEPTION 'FALHA auditoria de dono: %', audit; END IF;
  -- desfazer por lote
  rb := public.legacy_import_rollback(b);
  IF EXISTS (SELECT 1 FROM public.sales WHERE source_system = 'legado-pocketbase') OR EXISTS (SELECT 1 FROM public.rentals WHERE source_system = 'legado-pocketbase')
     OR EXISTS (SELECT 1 FROM public.property_captures WHERE source_system = 'legado-pocketbase') OR EXISTS (SELECT 1 FROM public.leads WHERE 'legado' = ANY (tags))
     OR EXISTS (SELECT 1 FROM public.personal_incomes WHERE import_hash IS NOT NULL) OR EXISTS (SELECT 1 FROM public.legacy_import_map WHERE batch_id = b) THEN RAISE EXCEPTION 'FALHA: o desfazer deixou rastro: %', rb; END IF;
  RAISE NOTICE 'IMPORTACAO LEGADA OK';
END $$;
ROLLBACK;
