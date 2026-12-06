-- my_lead_integrations devolvia erro "column reference broker_id is ambiguous" para TODOS (o ON CONFLICT (broker_id, source) colidia com a coluna de saída broker_id da função):
-- a tela de integrações de leads dos portais do corretor não abria. A diretiva abaixo manda o plpgsql preferir a coluna da tabela.
DO $do$
DECLARE def text;
BEGIN
  def := pg_get_functiondef(to_regprocedure('public.my_lead_integrations(uuid)'));
  IF position('#variable_conflict' IN def) = 0 THEN
    def := replace(def, 'AS $function$' || chr(10), 'AS $function$' || chr(10) || '#variable_conflict use_column' || chr(10));
    IF position('#variable_conflict' IN def) = 0 THEN
      def := regexp_replace(def, 'AS \$function\$\s*', E'AS $function$\n#variable_conflict use_column\n');
    END IF;
    IF position('#variable_conflict' IN def) = 0 THEN RAISE EXCEPTION 'my_lead_integrations: início do corpo não encontrado'; END IF;
    EXECUTE def;
  END IF;
END
$do$;
