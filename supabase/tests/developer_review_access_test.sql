-- Roda em produção com ROLLBACK. Conta de desenvolvedor com o modo desligado aprova cadastros PENDENTES, e só eles.
BEGIN;
DO $$
DECLARE bruno uuid; other uuid; n int; ok boolean; msg text; res text := '';
BEGIN
  SELECT d.user_id INTO bruno FROM public.developer_access d JOIN public.profiles p ON p.id = d.user_id WHERE NOT d.base_admin LIMIT 1;
  SELECT id INTO other FROM public.profiles WHERE access_status='approved' AND id <> bruno AND assigned_role='corretor' LIMIT 1;
  UPDATE public.developer_access SET mode_on = false WHERE user_id = bruno;
  DELETE FROM public.user_roles WHERE user_id = bruno AND role = 'admin';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', bruno, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  IF NOT public.can_review_access() THEN RAISE EXCEPTION 'FALHA: desenvolvedor não pode revisar'; END IF;
  IF public.is_admin() THEN RAISE EXCEPTION 'FALHA: modo desligado virou admin'; END IF;
  SELECT count(*) INTO n FROM public.profiles WHERE access_status <> 'pending' AND id <> bruno; IF n > 0 THEN RAISE EXCEPTION 'FALHA: lê % perfis não pendentes', n; END IF;
  BEGIN PERFORM public.review_user_access(other, 'corretor', 'approve'); RAISE EXCEPTION 'FALHA: alterou conta já aprovada'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FALHA%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.review_user_access(bruno, 'corretor', 'approve'); RAISE EXCEPTION 'FALHA: alterou a si mesmo'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FALHA%' THEN RAISE; END IF; END;
  RESET ROLE;
  RAISE NOTICE 'DEV REVISA ACESSO OK';
END $$;
ROLLBACK;
