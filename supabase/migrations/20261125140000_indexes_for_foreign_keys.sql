-- Índices nas chaves estrangeiras que o assistente de desempenho apontou sem cobertura (excluir uma locação/lote varria a tabela inteira).
CREATE INDEX IF NOT EXISTS purchase_proposals_rental_id_idx ON public.purchase_proposals (rental_id) WHERE rental_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS legacy_import_records_batch_idx ON public.legacy_import_records (batch_id);
CREATE INDEX IF NOT EXISTS legacy_import_usermap_broker_idx ON public.legacy_import_usermap (broker_id) WHERE broker_id IS NOT NULL;
