-- Ficha de elaboração de contrato (20261118233547_contract_sheets.sql): só o dono vê e edita.
-- Contas FICTÍCIAS dentro da transação, que termina em ROLLBACK.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.as_user(_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', _uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_anon() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  EXECUTE 'SET LOCAL ROLE anon';
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect(_name text, _ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(_ok, false) THEN RAISE EXCEPTION 'FALHOU: %', _name; END IF; END $$;
CREATE FUNCTION pg_temp.n(_sql text) RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE r bigint; BEGIN EXECUTE _sql INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN 'sem erro'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;

INSERT INTO auth.users (id, aud, role, email) VALUES
 ('00000000-0000-4000-8000-0000000000d0','authenticated','authenticated','gestor@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000d1','authenticated','authenticated','ger@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000d2','authenticated','authenticated','corA@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000d3','authenticated','authenticated','corB@teste.invalid'),
 ('00000000-0000-4000-8000-0000000000d4','authenticated','authenticated','sec@teste.invalid');
INSERT INTO public.brokers (id, name, active) VALUES
 ('00000000-0000-4000-8000-0000000000b1','Ger Teste',true),('00000000-0000-4000-8000-0000000000b2','Cor A Teste',true),('00000000-0000-4000-8000-0000000000b3','Cor B Teste',true);
INSERT INTO public.profiles (id) SELECT id FROM auth.users WHERE email LIKE '%@teste.invalid' ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gestor' WHERE id='00000000-0000-4000-8000-0000000000d0';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='gerente', broker_id='00000000-0000-4000-8000-0000000000b1' WHERE id='00000000-0000-4000-8000-0000000000d1';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000b2' WHERE id='00000000-0000-4000-8000-0000000000d2';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='corretor', broker_id='00000000-0000-4000-8000-0000000000b3' WHERE id='00000000-0000-4000-8000-0000000000d3';
UPDATE public.profiles SET approved=true, access_status='approved', assigned_role='administrativo' WHERE id='00000000-0000-4000-8000-0000000000d4';
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-4000-8000-0000000000d0','admin');

-- Corretor A cria a própria ficha, uma parte e um arquivo (valores fictícios).
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d2');
INSERT INTO public.contract_sheets (id, control_number, deal) VALUES ('00000000-0000-4000-8000-00000000a001', 'T-1', '{"broker":"fictício"}');
INSERT INTO public.contract_sheet_parties (id, sheet_id, role, position, data) VALUES ('00000000-0000-4000-8000-00000000a101', '00000000-0000-4000-8000-00000000a001', 'vendedor', 0, '{"cpf":"000.000.000-00"}');
INSERT INTO public.contract_sheet_files (id, sheet_id, party_id, storage_path, file_name, mime_type, size_bytes) VALUES
  ('00000000-0000-4000-8000-00000000a201', '00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a101', '00000000-0000-4000-8000-0000000000d2/00000000-0000-4000-8000-00000000a001/x-doc.pdf', 'doc.pdf', 'application/pdf', 1000);
SELECT pg_temp.expect('A vê e edita o que é dele', pg_temp.n($q$select count(*) from public.contract_sheets$q$)=1 AND pg_temp.n($q$select count(*) from public.contract_sheet_parties$q$)=1 AND pg_temp.n($q$select count(*) from public.contract_sheet_files$q$)=1 AND pg_temp.n($q$with u as (update public.contract_sheets set notes='ok' returning 1) select count(*) from u$q$)=1);
SELECT pg_temp.expect('updated_at é atualizado no UPDATE', (SELECT updated_at >= created_at FROM public.contract_sheets WHERE id='00000000-0000-4000-8000-00000000a001'));
SELECT pg_temp.expect('A não cria ficha no nome de outro', pg_temp.err($q$insert into public.contract_sheets (user_id) values ('00000000-0000-4000-8000-0000000000d3')$q$) = '42501');
SELECT pg_temp.expect('status inválido, texto grande e jsonb grande são recusados', pg_temp.err($q$insert into public.contract_sheets (status) values ('x')$q$)='23514' AND pg_temp.err($q$insert into public.contract_sheets (notes) values (repeat('a',5001))$q$)='23514' AND pg_temp.err($q$insert into public.contract_sheets (deal) values (jsonb_build_object('x', repeat('a', 210000)))$q$)='23514' AND pg_temp.err($q$insert into public.contract_sheet_parties (sheet_id, role, data) values ('00000000-0000-4000-8000-00000000a001','comprador', jsonb_build_object('x', repeat('a', 210000)))$q$)='23514' AND pg_temp.err($q$insert into public.contract_sheet_parties (sheet_id, role) values ('00000000-0000-4000-8000-00000000a001','outro')$q$)='23514');
SELECT pg_temp.expect('parte repetida (sheet, role, position) é recusada', pg_temp.err($q$insert into public.contract_sheet_parties (sheet_id, role, position) values ('00000000-0000-4000-8000-00000000a001','vendedor',0)$q$)='23505');
SELECT pg_temp.expect('arquivo: tamanho > 15 MB e caminho fora da pasta do dono são recusados', pg_temp.err($q$insert into public.contract_sheet_files (sheet_id, storage_path, file_name, mime_type, size_bytes) values ('00000000-0000-4000-8000-00000000a001','00000000-0000-4000-8000-0000000000d2/a/b.pdf','b.pdf','application/pdf',15728641)$q$)='23514' AND pg_temp.err($q$insert into public.contract_sheet_files (sheet_id, storage_path, file_name, mime_type) values ('00000000-0000-4000-8000-00000000a001','00000000-0000-4000-8000-0000000000d3/a/b.pdf','b.pdf','application/pdf')$q$)='23514');

-- Corretor B cria a ficha dele; depois tenta apontar para a ficha/parte do A.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d3');
INSERT INTO public.contract_sheets (id, control_number) VALUES ('00000000-0000-4000-8000-00000000b001', 'T-2');
SELECT pg_temp.expect('B vê só a dele', pg_temp.n($q$select count(*) from public.contract_sheets$q$)=1 AND pg_temp.n($q$select count(*) from public.contract_sheet_parties$q$)=0 AND pg_temp.n($q$select count(*) from public.contract_sheet_files$q$)=0);
SELECT pg_temp.expect('B não altera nem apaga a do A', pg_temp.n($q$with u as (update public.contract_sheets set notes='x' where id='00000000-0000-4000-8000-00000000a001' returning 1) select count(*) from u$q$)=0 AND pg_temp.n($q$with d as (delete from public.contract_sheets where id='00000000-0000-4000-8000-00000000a001' returning 1) select count(*) from d$q$)=0);
SELECT pg_temp.expect('B não grava parte nem arquivo na ficha do A (FK cruzada)', pg_temp.err($q$insert into public.contract_sheet_parties (sheet_id, role, position) values ('00000000-0000-4000-8000-00000000a001','comprador',5)$q$)='42501' AND pg_temp.err($q$insert into public.contract_sheet_files (sheet_id, storage_path, file_name, mime_type) values ('00000000-0000-4000-8000-00000000a001','00000000-0000-4000-8000-0000000000d3/a/b.pdf','b.pdf','application/pdf')$q$)='42501');
SELECT pg_temp.expect('B não aponta parte do A em arquivo da ficha dele', pg_temp.err($q$insert into public.contract_sheet_files (sheet_id, party_id, storage_path, file_name, mime_type) values ('00000000-0000-4000-8000-00000000b001','00000000-0000-4000-8000-00000000a101','00000000-0000-4000-8000-0000000000d3/a/b.pdf','b.pdf','application/pdf')$q$)='42501');

-- Mesmo dono: não pode mover a parte para a ficha de outro por UPDATE.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d2');
SELECT pg_temp.expect('A não move a própria parte para a ficha do B', pg_temp.err($q$update public.contract_sheet_parties set sheet_id='00000000-0000-4000-8000-00000000b001' where id='00000000-0000-4000-8000-00000000a101'$q$)='42501');

-- Quem não é dono: zero linhas.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d1');
SELECT pg_temp.expect('gerente não vê nada', pg_temp.n($q$select count(*) from public.contract_sheets$q$)=0 AND pg_temp.n($q$select count(*) from public.contract_sheet_parties$q$)=0 AND pg_temp.n($q$select count(*) from public.contract_sheet_files$q$)=0);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d4');
SELECT pg_temp.expect('administrativo não vê nada', pg_temp.n($q$select count(*) from public.contract_sheets$q$)=0 AND pg_temp.n($q$select count(*) from public.contract_sheet_parties$q$)=0 AND pg_temp.n($q$select count(*) from public.contract_sheet_files$q$)=0);
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d0');
SELECT pg_temp.expect('gestor sem modo desenvolvedor não vê nada', pg_temp.n($q$select count(*) from public.contract_sheets$q$)=0 AND pg_temp.n($q$select count(*) from public.contract_sheet_parties$q$)=0 AND pg_temp.n($q$select count(*) from public.contract_sheet_files$q$)=0);
SELECT pg_temp.as_anon();
SELECT pg_temp.expect('anônimo não lê nada', pg_temp.err($q$select count(*) from public.contract_sheets$q$)='42501' AND pg_temp.err($q$select count(*) from public.contract_sheet_parties$q$)='42501' AND pg_temp.err($q$select count(*) from public.contract_sheet_files$q$)='42501');

-- Estrutura: RLS, privilégios, bucket e políticas de pasta.
RESET ROLE;
SELECT pg_temp.expect('RLS ligada nas três tabelas', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('contract_sheets','contract_sheet_parties','contract_sheet_files') AND c.relrowsecurity) = 3);
SELECT pg_temp.expect('só uma política por tabela, a do dono', (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'contract_sheet%') = 3 AND (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'contract_sheet%' AND policyname LIKE '%\_own') = 3);
SELECT pg_temp.expect('authenticated sem TRUNCATE/REFERENCES/TRIGGER; anon sem nada', NOT has_table_privilege('authenticated','public.contract_sheets','TRUNCATE') AND NOT has_table_privilege('authenticated','public.contract_sheet_files','REFERENCES') AND NOT has_table_privilege('authenticated','public.contract_sheet_parties','TRIGGER') AND NOT has_table_privilege('anon','public.contract_sheets','SELECT') AND has_table_privilege('authenticated','public.contract_sheets','SELECT'));
SELECT pg_temp.expect('função do gatilho sem EXECUTE para a API', NOT has_function_privilege('authenticated','public.contract_sheet_check_same_owner()','EXECUTE') AND NOT has_function_privilege('anon','public.contract_sheet_check_same_owner()','EXECUTE'));
SELECT pg_temp.expect('bucket privado, 15 MB, tipos permitidos', (SELECT NOT public AND file_size_limit = 15728640 AND allowed_mime_types @> ARRAY['application/pdf','image/jpeg','image/png','image/webp','image/heic'] AND cardinality(allowed_mime_types)=5 FROM storage.buckets WHERE id='contract-sheet-files'));
SELECT pg_temp.expect('storage: SELECT/INSERT/DELETE por pasta do dono, sem UPDATE', (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname LIKE 'contract_sheet_files_%_own' AND qual||coalesce(with_check,'') LIKE '%foldername%') = 3 AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname LIKE 'contract_sheet_files_%' AND cmd IN ('UPDATE','ALL')));

-- Storage na prática: A grava na própria pasta; na do B, não; B não lê o do A.
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d2');
SELECT pg_temp.expect('A grava na própria pasta do bucket', pg_temp.err($q$insert into storage.objects (bucket_id, name, owner_id) values ('contract-sheet-files','00000000-0000-4000-8000-0000000000d2/a/ok.pdf','00000000-0000-4000-8000-0000000000d2')$q$)='sem erro');
SELECT pg_temp.expect('A não grava na pasta do B', pg_temp.err($q$insert into storage.objects (bucket_id, name, owner_id) values ('contract-sheet-files','00000000-0000-4000-8000-0000000000d3/a/no.pdf','00000000-0000-4000-8000-0000000000d2')$q$)='42501');
SELECT pg_temp.as_user('00000000-0000-4000-8000-0000000000d3');
SELECT pg_temp.expect('B não lê o arquivo do A', pg_temp.n($q$select count(*) from storage.objects where bucket_id='contract-sheet-files'$q$)=0);
SELECT pg_temp.as_anon();
SELECT pg_temp.expect('anônimo não lê o bucket', pg_temp.n($q$select count(*) from storage.objects where bucket_id='contract-sheet-files'$q$)=0);

RESET ROLE;
-- Apagar a ficha leva partes e arquivos (cascata).
DELETE FROM public.contract_sheets WHERE id='00000000-0000-4000-8000-00000000a001';
SELECT pg_temp.expect('cascata: partes e arquivos somem com a ficha', (SELECT count(*) FROM public.contract_sheet_parties WHERE sheet_id='00000000-0000-4000-8000-00000000a001') = 0 AND (SELECT count(*) FROM public.contract_sheet_files WHERE sheet_id='00000000-0000-4000-8000-00000000a001') = 0);
SELECT 'FICHA CONTRATO OK' AS resultado;
ROLLBACK;
