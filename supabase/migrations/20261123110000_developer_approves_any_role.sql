-- A conta de desenvolvedor aprova o primeiro acesso de QUALQUER cargo, como o gestor (inclusive "gestor"): com o modo ligado ela já é admin,
-- então o limite do cargo de gestor para o modo desligado só criava diferença e travava a aprovação.
DO $do$
DECLARE def text;
BEGIN
  def := pg_get_functiondef(to_regprocedure('public.review_user_access(uuid,text,text)'));
  IF position('is_developer_account()' IN def) = 0 THEN
    def := replace(def, 'AND NOT real_admin', 'AND NOT (real_admin OR public.is_developer_account())');
    IF position('is_developer_account()' IN def) = 0 THEN RAISE EXCEPTION 'review_user_access: trecho não encontrado'; END IF;
    EXECUTE def;
  END IF;
END
$do$;
