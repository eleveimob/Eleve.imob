-- Nova senha sem e-mail: o usuário pede, o gestor vê o código de 6 dígitos na Central do gestor e o repassa.
-- Quem grava e valida os códigos é a função de borda "signup" (service role); o banco só deixa o gestor LER.
create table if not exists public.password_reset_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null check (code ~ '^[0-9]{6}$'),
  attempts integer not null default 0,
  expires_at timestamptz not null default (now() + interval '60 minutes'),
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists password_reset_codes_user_idx on public.password_reset_codes (user_id, created_at desc);

alter table public.password_reset_codes enable row level security;
revoke all on public.password_reset_codes from anon, authenticated;
grant select on public.password_reset_codes to authenticated;
drop policy if exists "gestor lê pedidos de nova senha" on public.password_reset_codes;
create policy "gestor lê pedidos de nova senha" on public.password_reset_codes for select to authenticated using (public.is_admin());

-- O gestor pode dispensar um pedido (por exemplo, se não foi o próprio usuário que pediu).
create or replace function public.dismiss_password_reset(_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Somente o gestor pode dispensar pedidos.'; end if;
  update public.password_reset_codes set used_at = now() where id = _id and used_at is null;
end $$;
DO $g$ BEGIN IF to_regprocedure('public.dismiss_password_reset(uuid)') IS NOT NULL THEN EXECUTE 'revoke all on function public.dismiss_password_reset(uuid) from public, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.dismiss_password_reset(uuid)') IS NOT NULL THEN EXECUTE 'grant execute on function public.dismiss_password_reset(uuid) to authenticated'; END IF; END $g$;
