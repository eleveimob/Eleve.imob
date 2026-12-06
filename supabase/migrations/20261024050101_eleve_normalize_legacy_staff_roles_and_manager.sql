ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_assigned_role_check;
UPDATE public.profiles
SET assigned_role=CASE
 WHEN assigned_role='manager' AND EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.user_id=profiles.id AND ur.role='admin') THEN 'gestor'
 WHEN assigned_role='manager' THEN 'gerente'
 WHEN assigned_role='broker' THEN 'corretor'
 ELSE assigned_role END
WHERE assigned_role IN ('manager','broker');
ALTER TABLE public.profiles ADD CONSTRAINT profiles_assigned_role_check
CHECK(assigned_role IS NULL OR assigned_role IN ('corretor','gerente','administrativo','juridico','gestor'));
UPDATE public.profiles SET assigned_role='gestor',approved=true,access_status='approved' WHERE id=(SELECT id FROM auth.users WHERE lower(email)='arthur.barcellos@live.com');
