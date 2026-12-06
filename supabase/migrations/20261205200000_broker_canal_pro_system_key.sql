-- Canal Pro: a SECRET_KEY é do sistema (emitida pelo Grupo OLX por CRM); o corretor ativa a própria integração sem criar chave.
DO $do$
DECLARE
  def text := pg_get_functiondef(to_regprocedure('public.set_my_lead_integration(text,text,text,boolean,uuid)'));
  old text := 'enabled = _enabled AND (secret_hash IS NOT NULL';
BEGIN
  IF position(old IN def) = 0 THEN RAISE EXCEPTION 'set_my_lead_integration: trecho não encontrado'; END IF;
  EXECUTE replace(def, old, 'enabled = _enabled AND (_source = ''canal_pro'' OR secret_hash IS NOT NULL');
END
$do$;
