-- Código de verificação do cadastro: o gestor vê o código junto da solicitação e o repassa ao usuário, que o digita para confirmar.
-- (Já aplicado no projeto via Supabase; mantido aqui como registro.)
create table if not exists public.signup_verifications (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  verified_at timestamptz
);
alter table public.signup_verifications enable row level security;
revoke all on public.signup_verifications from anon, authenticated;
grant select on public.signup_verifications to authenticated;
drop policy if exists "gestor lê códigos de cadastro" on public.signup_verifications;
create policy "gestor lê códigos de cadastro" on public.signup_verifications for select to authenticated using (public.is_admin());

-- Quem já tinha conta não precisa do código.
insert into public.signup_verifications (user_id, code, verified_at)
select id, '000000', now() from auth.users
on conflict (user_id) do nothing;

-- Situação do código do próprio usuário (nunca devolve o código).
create or replace function public.signup_code_status()
returns jsonb language sql security definer set search_path = '' stable as $$
  select coalesce((
    select jsonb_build_object('required', v.verified_at is null, 'attempts', v.attempts, 'locked', v.attempts >= 5 and v.verified_at is null)
    from public.signup_verifications v where v.user_id = (select auth.uid())
  ), jsonb_build_object('required', false, 'attempts', 0, 'locked', false));
$$;

-- O usuário informa o código que o gestor enviou. 5 erros bloqueiam até o gestor gerar outro código.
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
  raise exception 'Código incorreto. Restam % tentativa(s).', greatest(0, 4 - v.attempts);
end $$;

-- O gestor gera um novo código (zera as tentativas) para um usuário que ainda não confirmou.
create or replace function public.regenerate_signup_code(_user_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare novo text := lpad((floor(random() * 1000000))::int::text, 6, '0');
begin
  if not public.is_admin() then raise exception 'Somente o gestor pode gerar códigos.'; end if;
  insert into public.signup_verifications (user_id, code) values (_user_id, novo)
  on conflict (user_id) do update set code = novo, attempts = 0, verified_at = null, created_at = now()
  where public.signup_verifications.verified_at is null;
  return novo;
end $$;

-- Dupla confirmação: ninguém é aprovado antes de informar o código recebido do gestor.
create or replace function public.require_signup_code_before_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.approved is true and old.approved is distinct from true
     and exists (select 1 from public.signup_verifications v where v.user_id = new.id and v.verified_at is null) then
    raise exception 'O usuário ainda não confirmou o código de verificação. Envie o código a ele e aguarde.';
  end if;
  return new;
end $$;
drop trigger if exists require_signup_code_before_approval on public.profiles;
create trigger require_signup_code_before_approval before update on public.profiles
for each row execute function public.require_signup_code_before_approval();

DO $g$ BEGIN IF to_regprocedure('public.signup_code_status()') IS NOT NULL THEN EXECUTE 'revoke all on function public.signup_code_status() from public, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.verify_signup_code(text)') IS NOT NULL THEN EXECUTE 'revoke all on function public.verify_signup_code(text) from public, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.regenerate_signup_code(uuid)') IS NOT NULL THEN EXECUTE 'revoke all on function public.regenerate_signup_code(uuid) from public, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.signup_code_status()') IS NOT NULL THEN EXECUTE 'grant execute on function public.signup_code_status() to authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.verify_signup_code(text)') IS NOT NULL THEN EXECUTE 'grant execute on function public.verify_signup_code(text) to authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.regenerate_signup_code(uuid)') IS NOT NULL THEN EXECUTE 'grant execute on function public.regenerate_signup_code(uuid) to authenticated'; END IF; END $g$;
