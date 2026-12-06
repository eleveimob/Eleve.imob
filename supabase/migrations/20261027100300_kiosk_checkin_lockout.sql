-- Reforço do check-in do tablet: a função confere a senha de login do corretor. Além do limite de 8 erros por 5 minutos,
-- agora há um teto por hora (por corretor) e um teto geral (todos os corretores) para barrar quem tenta adivinhar a senha
-- de colegas aos poucos ou passando de um corretor para outro. Erros legítimos de digitação ficam longe desses tetos.
create or replace function public.checkin_attendance_kiosk(_broker_id uuid, _password text)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  today_sp date := public.attendance_local_date();
  already_drawn boolean;
  matched_user_id uuid;
  recent_failures integer;
  hourly_failures integer;
  global_failures integer;
begin
  perform public.close_expired_attendance_days();

  delete from public.attendance_checkin_attempts
  where attempted_at < clock_timestamp() - interval '1 day';

  select exists (
    select 1 from public.attendance_days
    where attendance_date = today_sp
      and drawn_at is not null
  ) into already_drawn;

  if already_drawn then
    raise exception 'A roleta de hoje já foi sorteada.';
  end if;

  if not exists (select 1 from public.brokers where id = _broker_id and active) then
    raise exception 'Corretor não encontrado.';
  end if;

  select count(*) into recent_failures
  from public.attendance_checkin_attempts
  where broker_id = _broker_id
    and success = false
    and attempted_at > clock_timestamp() - interval '5 minutes';

  if recent_failures >= 8 then
    raise exception 'Muitas tentativas incorretas. Aguarde alguns minutos e tente novamente.';
  end if;

  select count(*) into hourly_failures
  from public.attendance_checkin_attempts
  where broker_id = _broker_id
    and success = false
    and attempted_at > clock_timestamp() - interval '1 hour';

  if hourly_failures >= 20 then
    raise exception 'Check-in bloqueado por excesso de tentativas incorretas. Tente de novo em cerca de 1 hora ou avise o gestor.';
  end if;

  select count(*) into global_failures
  from public.attendance_checkin_attempts
  where success = false
    and attempted_at > clock_timestamp() - interval '10 minutes';

  if global_failures >= 40 then
    raise exception 'Muitas tentativas incorretas no check-in. Aguarde alguns minutos.';
  end if;

  select p.id into matched_user_id
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.broker_id = _broker_id
    and p.approved = true
    and u.encrypted_password is not null
    and u.encrypted_password = extensions.crypt(_password, u.encrypted_password)
  limit 1;

  insert into public.attendance_checkin_attempts (broker_id, success)
  values (_broker_id, matched_user_id is not null);

  if matched_user_id is null then
    return false;
  end if;

  insert into public.attendance_checkins (checkin_date, broker_id, checked_in_at)
  values (today_sp, _broker_id, clock_timestamp())
  on conflict (checkin_date, broker_id) do update set
    checked_in_at = excluded.checked_in_at;

  update public.attendance_checkin_snapshot
  set checkin_date = today_sp,
      checked_in_at = clock_timestamp(),
      updated_at = now()
  where broker_id = _broker_id;

  return true;
end;
$function$;
DO $g$ BEGIN IF to_regprocedure('public.checkin_attendance_kiosk(uuid, text)') IS NOT NULL THEN EXECUTE 'revoke all on function public.checkin_attendance_kiosk(uuid, text) from public, anon'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.checkin_attendance_kiosk(uuid, text)') IS NOT NULL THEN EXECUTE 'grant execute on function public.checkin_attendance_kiosk(uuid, text) to authenticated'; END IF; END $g$;
