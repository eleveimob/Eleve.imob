-- Conversas com a Nicole: arquivar e excluir respeitam quem enxerga a conversa (20261118110000_whatsapp_conversas_arquivar_excluir.sql).
-- Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_ok, false) THEN RAISE EXCEPTION 'FALHOU: %', _name; END IF; END $$;
CREATE FUNCTION pg_temp.n(_sql text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE r bigint; BEGIN EXECUTE _sql INTO r; RETURN r; END $$;

INSERT INTO auth.users (id, aud, role, email) VALUES
 ('00000000-0000-4000-8000-0000000000a0','authenticated','authenticated','gestor@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a1','authenticated','authenticated','ger@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000a2','authenticated','authenticated','corA@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000b2','authenticated','authenticated','corB@teste.invalid');
INSERT INTO public.brokers (id, name, active) VALUES
 ('00000000-0000-4000-8000-0000000000c1','Ger',true),('00000000-0000-4000-8000-0000000000c2','Cor A Teste',true),('00000000-0000-4000-8000-0000000000d2','Cor B',true);
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gestor' WHERE id='00000000-0000-4000-8000-0000000000a0';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente', broker_id='00000000-0000-4000-8000-0000000000c1' WHERE id='00000000-0000-4000-8000-0000000000a1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000c2' WHERE id='00000000-0000-4000-8000-0000000000a2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000d2' WHERE id='00000000-0000-4000-8000-0000000000b2';
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-4000-8000-0000000000a0','admin');
INSERT INTO public.user_page_permissions (user_id, page_key, can_manage)
  SELECT u.id, r.page_key, r.can_manage FROM auth.users u JOIN public.rbac_role_pages r ON r.role = 'corretor' WHERE u.email IN ('corA@teste.invalid','corB@teste.invalid') ON CONFLICT DO NOTHING;

SET LOCAL session_replication_role = replica;
INSERT INTO public.leads (id, name, phone, source, stage, owner_broker_id) VALUES ('00000000-0000-4000-8000-000000000a01','Lead do A','12900000001','manual','new','00000000-0000-4000-8000-0000000000c2');
INSERT INTO public.whatsapp_conversations (id, phone, status, profile, lead_id) VALUES
 ('00000000-0000-4000-8000-000000000b01','5512900000011','bot','{}','00000000-0000-4000-8000-000000000a01'),
 ('00000000-0000-4000-8000-000000000b02','5512900000012','bot','{}',NULL);
INSERT INTO public.whatsapp_messages (conversation_id, direction, author, body) VALUES
 ('00000000-0000-4000-8000-000000000b01','in','customer','oi'),('00000000-0000-4000-8000-000000000b02','in','customer','oi');
SET LOCAL session_replication_role = origin;

-- Gestor: NÃO exclui nem arquiva conversa do lead de um corretor; exclui a que não tem lead.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a0');
SELECT pg_temp.expect('gestor não exclui conversa de lead de corretor', pg_temp.n($q$with d as (delete from public.whatsapp_conversations where id='00000000-0000-4000-8000-000000000b01' returning 1) select count(*) from d$q$) = 0);
SELECT pg_temp.expect('gestor não arquiva conversa de lead de corretor', pg_temp.n($q$with u as (update public.whatsapp_conversations set archived_at = now() where id='00000000-0000-4000-8000-000000000b01' returning 1) select count(*) from u$q$) = 0);
SELECT pg_temp.expect('gestor arquiva a conversa sem lead', pg_temp.n($q$with u as (update public.whatsapp_conversations set archived_at = now() where id='00000000-0000-4000-8000-000000000b02' returning 1) select count(*) from u$q$) = 1);
SELECT pg_temp.expect('gestor exclui a conversa sem lead', pg_temp.n($q$with d as (delete from public.whatsapp_conversations where id='00000000-0000-4000-8000-000000000b02' returning 1) select count(*) from d$q$) = 1);
-- Gerente e outro corretor: nada.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.expect('gerente não exclui', pg_temp.n($q$with d as (delete from public.whatsapp_conversations where id='00000000-0000-4000-8000-000000000b01' returning 1) select count(*) from d$q$) = 0);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000b2');
SELECT pg_temp.expect('outro corretor não exclui', pg_temp.n($q$with d as (delete from public.whatsapp_conversations where id='00000000-0000-4000-8000-000000000b01' returning 1) select count(*) from d$q$) = 0);
-- Dono do lead: arquiva, desarquiva e exclui (as mensagens saem junto).
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.expect('corretor dono arquiva', pg_temp.n($q$with u as (update public.whatsapp_conversations set archived_at = now() where id='00000000-0000-4000-8000-000000000b01' returning 1) select count(*) from u$q$) = 1);
SELECT pg_temp.expect('corretor dono desarquiva', pg_temp.n($q$with u as (update public.whatsapp_conversations set archived_at = null where id='00000000-0000-4000-8000-000000000b01' returning 1) select count(*) from u$q$) = 1);
SELECT pg_temp.expect('corretor dono exclui', pg_temp.n($q$with d as (delete from public.whatsapp_conversations where id='00000000-0000-4000-8000-000000000b01' returning 1) select count(*) from d$q$) = 1);
RESET ROLE;
SELECT pg_temp.expect('as mensagens da conversa excluída saíram junto', pg_temp.n($q$select count(*) from public.whatsapp_messages where conversation_id in ('00000000-0000-4000-8000-000000000b01','00000000-0000-4000-8000-000000000b02')$q$) = 0);
SELECT 'todos os testes passaram' AS resultado;
ROLLBACK;
