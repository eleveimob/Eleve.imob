-- Correção de segurança: o contador de tentativas do código de cadastro nunca era gravado.
-- A função fazia UPDATE attempts + 1 e depois RAISE EXCEPTION; a exceção desfaz a transação inteira, então
-- o código de 6 dígitos podia ser chutado sem limite. Agora o código errado devolve false (a chamada termina
-- normalmente e a tentativa fica gravada); só "sem login" e "bloqueado" continuam sendo exceção.
create or replace function public.verify_signup_code(_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  v public.signup_verifications%rowtype;
begin
  if me is null then raise exception 'Entre na sua conta para informar o código.'; end if;
  select * into v from public.signup_verifications where user_id = me for update;
  if not found or v.verified_at is not null then return true; end if;
  if v.attempts >= 5 then raise exception 'Muitas tentativas incorretas. Peça ao gestor um novo código.'; end if;
  if regexp_replace(coalesce(_code, ''), '\D', '', 'g') = v.code then
    update public.signup_verifications set verified_at = now() where user_id = me;
    return true;
  end if;
  update public.signup_verifications set attempts = attempts + 1 where user_id = me;
  return false;
end $$;
DO $g$ BEGIN IF to_regprocedure('public.verify_signup_code(text)') IS NOT NULL THEN EXECUTE 'revoke all on function public.verify_signup_code(text) from public, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.verify_signup_code(text)') IS NOT NULL THEN EXECUTE 'grant execute on function public.verify_signup_code(text) to authenticated'; END IF; END $g$;
