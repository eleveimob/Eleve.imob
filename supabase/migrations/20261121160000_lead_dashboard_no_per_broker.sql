-- Resumo de leads do gestor: só totais da imobiliária. Some o filtro por corretor e a tabela por corretor (o gestor vê apenas a linha dos leads SEM dono),
-- porque os leads são privados de cada corretor. O corretor segue vendo só o próprio resumo.
DO $do$
DECLARE def text;
BEGIN
  def := pg_get_functiondef(to_regprocedure('public.lead_dashboard(date,date,uuid,text,timestamptz)'));
  IF position('NOT director OR l.owner_broker_id IS NULL' IN def) = 0 THEN
    def := regexp_replace(def, 'eff := CASE WHEN director THEN _broker ELSE NULL END;', 'eff := NULL;');
    def := regexp_replace(def, 'FROM l\s+GROUP BY l\.owner_broker_id\s*\)', 'FROM l WHERE NOT director OR l.owner_broker_id IS NULL GROUP BY l.owner_broker_id )');
    IF position('NOT director OR l.owner_broker_id IS NULL' IN def) = 0 OR position('eff := NULL;' IN def) = 0 THEN
      RAISE EXCEPTION 'lead_dashboard: trechos não encontrados';
    END IF;
    EXECUTE def;
  END IF;
END
$do$;
