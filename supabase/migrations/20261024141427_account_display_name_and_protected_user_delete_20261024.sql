CREATE OR REPLACE FUNCTION public.update_my_display_name(_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE clean_name text; linked_broker uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sessão necessária.'; END IF;
 clean_name := trim(regexp_replace(coalesce(_name,''), '\s+', ' ', 'g'));
 IF char_length(clean_name) < 2 OR char_length(clean_name) > 120 THEN RAISE EXCEPTION 'Nome deve ter entre 2 e 120 caracteres.'; END IF;
 UPDATE public.profiles SET full_name=clean_name WHERE id=auth.uid() RETURNING broker_id INTO linked_broker;
 IF NOT FOUND THEN RAISE EXCEPTION 'Perfil não encontrado.'; END IF;
 IF linked_broker IS NOT NULL THEN
   UPDATE public.brokers SET name=clean_name, updated_at=now() WHERE id=linked_broker;
 END IF;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.update_my_display_name(text)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.update_my_display_name(text) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.update_my_display_name(text)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.update_my_display_name(text) TO authenticated'; END IF; END $g$;
CREATE OR REPLACE FUNCTION public.admin_delete_user(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE target_email text;
BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Somente o gestor pode excluir contas.'; END IF;
 IF _user_id IS NULL OR _user_id = auth.uid() THEN RAISE EXCEPTION 'Não pode excluir sua própria conta.'; END IF;
 SELECT coalesce(p.email,u.email) INTO target_email FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id WHERE u.id=_user_id FOR UPDATE OF u;
 IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado.'; END IF;
 IF lower(trim(target_email))='arthur.barcellos@live.com' THEN RAISE EXCEPTION 'A conta principal da ELEVE não pode ser excluída.'; END IF;
 DELETE FROM public.user_roles WHERE user_id=_user_id;
 DELETE FROM public.user_page_permissions WHERE user_id=_user_id;
 DELETE FROM public.profiles WHERE id=_user_id;
 DELETE FROM auth.users WHERE id=_user_id;
END $$;
DO $g$ BEGIN IF to_regprocedure('public.admin_delete_user(uuid)') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC,anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.admin_delete_user(uuid)') IS NOT NULL THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated'; END IF; END $g$;
