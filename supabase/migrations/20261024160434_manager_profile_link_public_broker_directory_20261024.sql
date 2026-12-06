-- Diretório limitado a nomes/IDs públicos da equipe aprovada, não expõe telefone, email ou dados bancários.
CREATE OR REPLACE FUNCTION public.verified_broker_directory()
RETURNS TABLE(id uuid,name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF (SELECT auth.uid()) IS NULL OR NOT EXISTS (
   SELECT 1 FROM public.profiles p WHERE p.id=(SELECT auth.uid())
   AND p.approved IS TRUE AND p.access_status='approved'
 ) THEN RAISE EXCEPTION 'Acesso não autorizado.'; END IF;
 RETURN QUERY SELECT b.id,b.name FROM public.brokers b WHERE b.active=true ORDER BY b.name;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.verified_broker_directory()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.verified_broker_directory() FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.verified_broker_directory()') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.verified_broker_directory() TO authenticated'; END IF; END $g$;

-- Cargos gerente também precisam de broker_id para consultar apenas suas atribuições pessoais.
CREATE OR REPLACE FUNCTION public.attach_manager_broker_profile()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE matched uuid;
BEGIN
 IF NEW.approved IS TRUE AND NEW.access_status='approved'
   AND NEW.assigned_role='gerente' AND NEW.broker_id IS NULL THEN
   SELECT id INTO matched FROM public.brokers
   WHERE lower(trim(email))=lower(trim(NEW.email)) AND nullif(trim(NEW.email),'') IS NOT NULL
   ORDER BY active DESC LIMIT 1;
   IF matched IS NULL THEN
     INSERT INTO public.brokers(name,email,active)
     VALUES(coalesce(nullif(trim(NEW.full_name),''),split_part(NEW.email,'@',1)),NEW.email,true)
     RETURNING id INTO matched;
   END IF;
   NEW.broker_id:=matched;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_attach_manager_broker_profile ON public.profiles;
CREATE TRIGGER trg_attach_manager_broker_profile
BEFORE INSERT OR UPDATE OF assigned_role,approved,access_status,broker_id ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.attach_manager_broker_profile();
DO $g$ BEGIN IF to_regprocedure('public.attach_manager_broker_profile()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.attach_manager_broker_profile() FROM PUBLIC,anon,authenticated'; END IF; END $g$;
-- Backfill só para gerentes aprovados atualmente sem vínculo.
UPDATE public.profiles SET broker_id=NULL
WHERE assigned_role='gerente' AND approved=true AND access_status='approved' AND broker_id IS NULL;

-- A lista de gerências não dá acesso aos dados financeiros corporativos.
CREATE INDEX IF NOT EXISTS idx_proposals_property_code_upper ON public.purchase_proposals ((upper(trim(property_code))));
