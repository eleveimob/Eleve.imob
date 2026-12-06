-- "Enviar link ao proprietário" (captações): o botão aparece para corretor e gerente, mas a função do banco só aceitava o gestor ("Somente gestor autorizado pode criar links").
-- Agora o corretor (e o gerente) cria o link em nome DELE mesmo; o gestor continua criando para qualquer corretor.
DO $do$
DECLARE def text;
BEGIN
  def := pg_get_functiondef(to_regprocedure('public.create_capture_authorization_link(text,uuid,uuid[],text)'));
  IF position('eleve_approved_broker_id' IN def) = 0 THEN
    def := replace(def, 'IF NOT public.is_admin() THEN RAISE EXCEPTION ''Somente gestor autorizado pode criar links.''; END IF;',
      'IF NOT (public.is_admin() OR (public.eleve_approved_broker_id() IS NOT NULL AND public.has_page_access(''captures'', true) AND _seller_broker_id = public.eleve_approved_broker_id())) THEN RAISE EXCEPTION ''Você só pode criar links de autorização em seu próprio nome.''; END IF;');
    IF position('eleve_approved_broker_id' IN def) = 0 THEN RAISE EXCEPTION 'create_capture_authorization_link: trecho não encontrado'; END IF;
    EXECUTE def;
  END IF;
END
$do$;
