-- Importação do sistema legado (PocketBase): proveniência, lotes, registros preservados e a "marca de importação".
-- Aditivo e idempotente. Nada aqui altera dado existente. Só o service_role (importador) escreve; leitura só por gestor/desenvolvedor
-- (e, nos registros preservados, pelo corretor dono). Os dados em si NÃO ficam em arquivo versionado.

CREATE TABLE IF NOT EXISTS public.legacy_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  file_hash text NOT NULL,
  label text,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'applied', 'rolled_back', 'failed')),
  counts jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- Uma linha por registro do backup: o que aconteceu com ele (inserido, mesclado, ignorado, quarentena), o id novo e o valor anterior
-- dos campos preenchidos por mescla (para desfazer por lote).
CREATE TABLE IF NOT EXISTS public.legacy_import_map (
  entity text NOT NULL,
  legacy_id text NOT NULL,
  new_id uuid,
  batch_id uuid REFERENCES public.legacy_import_batches(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('inserted', 'merged', 'ignored', 'quarantine')),
  source_hash text,
  reason text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  previous jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity, legacy_id)
);
CREATE INDEX IF NOT EXISTS legacy_import_map_batch_idx ON public.legacy_import_map (batch_id, entity);
CREATE INDEX IF NOT EXISTS legacy_import_map_new_idx ON public.legacy_import_map (entity, new_id) WHERE new_id IS NOT NULL;

-- Conteúdo do backup que não tem tela/campo de destino (histórico do lead, premiações, divisão de comissão, dados de contato do cliente).
CREATE TABLE IF NOT EXISTS public.legacy_import_records (
  entity text NOT NULL,
  legacy_id text NOT NULL,
  batch_id uuid REFERENCES public.legacy_import_batches(id) ON DELETE SET NULL,
  owner_broker_id uuid REFERENCES public.brokers(id) ON DELETE SET NULL,
  occurred_at timestamptz,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity, legacy_id)
);
CREATE INDEX IF NOT EXISTS legacy_import_records_owner_idx ON public.legacy_import_records (owner_broker_id, entity);

ALTER TABLE public.legacy_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legacy_import_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legacy_import_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.legacy_import_batches, public.legacy_import_map, public.legacy_import_records FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.legacy_import_batches, public.legacy_import_map, public.legacy_import_records TO authenticated;
GRANT ALL ON public.legacy_import_batches, public.legacy_import_map, public.legacy_import_records TO service_role;

DROP POLICY IF EXISTS legacy_batches_admin_read ON public.legacy_import_batches;
CREATE POLICY legacy_batches_admin_read ON public.legacy_import_batches FOR SELECT TO authenticated USING (public.is_admin() OR public.is_developer_mode());
DROP POLICY IF EXISTS legacy_map_admin_read ON public.legacy_import_map;
CREATE POLICY legacy_map_admin_read ON public.legacy_import_map FOR SELECT TO authenticated USING (public.is_admin() OR public.is_developer_mode());
DROP POLICY IF EXISTS legacy_records_admin_read ON public.legacy_import_records;
CREATE POLICY legacy_records_admin_read ON public.legacy_import_records FOR SELECT TO authenticated USING (public.is_admin() OR public.is_developer_mode());
-- O corretor dono lê só o que é dele (histórico, dados de contato dos próprios leads); gerente e demais corretores não.
DROP POLICY IF EXISTS legacy_records_owner_read ON public.legacy_import_records;
CREATE POLICY legacy_records_owner_read ON public.legacy_import_records FOR SELECT TO authenticated
  USING (owner_broker_id IS NOT NULL AND owner_broker_id = public.eleve_approved_broker_id() AND entity IN ('lead_history', 'lead_contact', 'lead_extra'));

-- Marca de importação: só uma função SECURITY DEFINER do importador liga (set_config não é exposto pela API). Ela dispensa duas
-- exigências de documento que não existem para negócios que já estavam fechados no sistema antigo. Sem a marca, nada muda.
CREATE OR REPLACE FUNCTION public.rentals_require_signed_contract()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
  IF coalesce(current_setting('eleve.legacy_import', true), '') = 'on' THEN RETURN NEW; END IF;
  IF NEW.status='signed'
     AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'signed') THEN
    IF NEW.contract_date IS NULL THEN
      RAISE EXCEPTION 'Informe a data real da assinatura do contrato.';
    END IF;
    IF nullif(trim(coalesce(NEW.contract_path,'')),'') IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.lead_documents d
         WHERE d.id = NEW.lead_document_id AND d.kind = 'contract'
           AND nullif(trim(d.storage_path),'') IS NOT NULL
       ) THEN
      RAISE EXCEPTION 'Anexe o contrato assinado antes de confirmar a locação.';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.leads_require_transaction_docs()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
 IF coalesce(current_setting('eleve.legacy_import', true), '') = 'on' THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' OR NEW.stage IS DISTINCT FROM OLD.stage THEN
   IF NEW.stage = 'proposal' AND NOT EXISTS (
     SELECT 1 FROM public.lead_documents d WHERE d.lead_id=NEW.id AND d.kind='proposal'
   ) THEN RAISE EXCEPTION 'Para avançar à proposta, anexe a proposta do imóvel.'; END IF;
   IF NEW.stage = 'won' AND (
      NOT EXISTS (SELECT 1 FROM public.lead_documents d WHERE d.lead_id=NEW.id AND d.kind='contract')
      OR NOT EXISTS (SELECT 1 FROM public.lead_documents d WHERE d.lead_id=NEW.id AND d.kind='owner_signed_proposal')
   ) THEN RAISE EXCEPTION 'Para fechar, anexe o contrato e a proposta assinada pelo proprietário.'; END IF;
 END IF;
 IF NEW.proposal_status = 'aceita' AND
   (TG_OP='INSERT' OR NEW.proposal_status IS DISTINCT FROM OLD.proposal_status)
   AND NOT EXISTS (
     SELECT 1 FROM public.lead_documents d WHERE d.lead_id=NEW.id AND d.kind='owner_signed_proposal'
   )
 THEN RAISE EXCEPTION 'Para aceitar a proposta, anexe a assinatura do proprietário.'; END IF;
 RETURN NEW;
END;
$function$;

-- Normalização de texto para reconhecer o mesmo cliente (sem acento, minúsculas, espaços simples).
CREATE OR REPLACE FUNCTION public.legacy_norm(_t text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT nullif(btrim(regexp_replace(translate(lower(coalesce(_t, '')), 'áàãâäéèêëíìîïóòõôöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', ' ', 'g')), '')
$$;
