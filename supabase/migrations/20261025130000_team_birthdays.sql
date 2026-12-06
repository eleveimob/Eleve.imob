-- Aniversários da equipe: data de nascimento do usuário e lista mínima (nome, foto, dia/mês) para todos os aprovados.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS birth_date date;

CREATE OR REPLACE FUNCTION public.get_my_birth_date()
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT COALESCE(
    (SELECT p.birth_date FROM public.profiles p WHERE p.id = auth.uid()),
    (SELECT d.birth_date FROM public.profiles p JOIN public.broker_private_details d ON d.broker_id = p.broker_id WHERE p.id = auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.set_my_birth_date(_birth_date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE bid uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Faça login para continuar.' USING ERRCODE = '42501'; END IF;
  IF _birth_date IS NOT NULL AND (_birth_date > current_date OR _birth_date < date '1900-01-01') THEN
    RAISE EXCEPTION 'Data de nascimento inválida.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.profiles SET birth_date = _birth_date WHERE id = auth.uid() RETURNING broker_id INTO bid;
  IF bid IS NOT NULL THEN
    UPDATE public.broker_private_details SET birth_date = _birth_date WHERE broker_id = bid;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.team_birthdays(_days_ahead integer DEFAULT 30)
RETURNS TABLE (person_key text, display_name text, photo_url text, birth_day integer, birth_month integer, days_until integer, is_me boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  horizon integer := LEAST(GREATEST(COALESCE(_days_ahead, 30), 0), 366);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND approved) THEN
    RETURN;
  END IF;
  RETURN QUERY
  WITH people AS (
    SELECT 'u:' || p.id::text AS pkey,
           COALESCE(NULLIF(b.name, ''), NULLIF(p.full_name, ''), split_part(p.email, '@', 1)) AS dname,
           COALESCE(b.photo_url, p.avatar_url) AS photo,
           COALESCE(d.birth_date, p.birth_date) AS bd,
           (p.id = auth.uid()) AS me
    FROM public.profiles p
    LEFT JOIN public.brokers b ON b.id = p.broker_id
    LEFT JOIN public.broker_private_details d ON d.broker_id = p.broker_id
    WHERE p.approved
    UNION ALL
    SELECT 'b:' || b.id::text, b.name, b.photo_url, d.birth_date, false
    FROM public.brokers b
    JOIN public.broker_private_details d ON d.broker_id = b.id
    WHERE b.active AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.broker_id = b.id AND p.approved)
  ), nxt AS (
    SELECT pe.*, EXTRACT(day FROM pe.bd)::int AS dd, EXTRACT(month FROM pe.bd)::int AS mm,
      CASE WHEN EXTRACT(month FROM pe.bd) = 2 AND EXTRACT(day FROM pe.bd) = 29
        THEN make_date(EXTRACT(year FROM today)::int, 3, 1) ELSE make_date(EXTRACT(year FROM today)::int, EXTRACT(month FROM pe.bd)::int, EXTRACT(day FROM pe.bd)::int) END AS this_year
    FROM people pe WHERE pe.bd IS NOT NULL
  ), calc AS (
    SELECT n.*, CASE WHEN n.this_year >= today THEN n.this_year
      ELSE (CASE WHEN n.mm = 2 AND n.dd = 29 THEN make_date(EXTRACT(year FROM today)::int + 1, 3, 1) ELSE make_date(EXTRACT(year FROM today)::int + 1, n.mm, n.dd) END) END AS next_date
    FROM nxt n
  )
  SELECT c.pkey, c.dname, c.photo, c.dd, c.mm, (c.next_date - today)::int, c.me
  FROM calc c WHERE (c.next_date - today) <= horizon
  ORDER BY (c.next_date - today), c.dname;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_birth_date(), public.set_my_birth_date(date), public.team_birthdays(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_my_birth_date(), public.set_my_birth_date(date), public.team_birthdays(integer) TO authenticated;
