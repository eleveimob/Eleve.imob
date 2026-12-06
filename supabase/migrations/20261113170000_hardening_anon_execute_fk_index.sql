-- Rodada E, 4.1: o papel anônimo não precisa chamar funções auxiliares de permissão (nenhuma política de RLS para anon as usa; conferido em pg_policies).
-- Idempotente. Também cobre a chave estrangeira sem índice apontada pelo advisor.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname IN ('eleve_is_team_manager', 'eleve_team_broker_ids', 'eleve_role', 'eleve_role_can')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS proposal_links_proposal_id_idx ON public.proposal_links (proposal_id) WHERE proposal_id IS NOT NULL;
