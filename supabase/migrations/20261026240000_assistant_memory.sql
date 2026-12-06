-- Memória contínua do assistente "Bolsonaro": regras, procedimentos e correções aprendidas nas conversas.
-- O assistente grava e lê pela função de borda (service role). Regra do time só vale depois de aprovada pelo gestor
-- (quando quem ensinou foi o gestor, já nasce ativa); preferência pessoal vale só para quem ensinou.

create table if not exists public.assistant_memory (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  scope text not null check (scope in ('team', 'user')),
  user_id uuid references auth.users(id) on delete cascade,
  kind text not null check (kind in ('rule', 'procedure', 'correction', 'preference', 'fact')),
  title text not null check (char_length(title) between 3 and 120),
  content text not null check (char_length(content) between 5 and 800),
  keywords text[] not null default '{}',
  status text not null default 'pending' check (status in ('active', 'pending', 'archived')),
  source_excerpt text check (source_excerpt is null or char_length(source_excerpt) <= 400),
  uses integer not null default 0,
  last_used_at timestamptz
);

create index if not exists assistant_memory_status_idx on public.assistant_memory (scope, status);
create index if not exists assistant_memory_user_idx on public.assistant_memory (user_id);

alter table public.assistant_memory enable row level security;
revoke all on public.assistant_memory from anon;
grant select, update, delete on public.assistant_memory to authenticated;

-- Ver: gestor vê tudo; os demais veem as regras ativas do time e o que é deles.
drop policy if exists "assistant memory read" on public.assistant_memory;
create policy "assistant memory read" on public.assistant_memory for select to authenticated using (
  public.is_admin(auth.uid())
  or (scope = 'team' and status = 'active')
  or user_id = auth.uid()
);

-- Aprovar, arquivar e editar: só o gestor.
drop policy if exists "assistant memory manage" on public.assistant_memory;
create policy "assistant memory manage" on public.assistant_memory for update to authenticated
  using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

-- Excluir: o gestor exclui qualquer uma; cada pessoa exclui as próprias preferências e sugestões.
drop policy if exists "assistant memory delete" on public.assistant_memory;
create policy "assistant memory delete" on public.assistant_memory for delete to authenticated using (
  public.is_admin(auth.uid()) or user_id = auth.uid()
);

create or replace function public.assistant_memory_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists assistant_memory_touch_trg on public.assistant_memory;
create trigger assistant_memory_touch_trg before update on public.assistant_memory for each row execute function public.assistant_memory_touch();
