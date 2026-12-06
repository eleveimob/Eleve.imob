-- Monthly goals are historical records once a month has ended.
-- Managers may create/update only the current month and future months.
CREATE OR REPLACE FUNCTION public.prevent_past_monthly_goal_changes()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  current_month_start date := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date;
  goal_month_start date := make_date(NEW.year, NEW.month, 1);
BEGIN
  IF goal_month_start < current_month_start THEN
    RAISE EXCEPTION 'Metas de meses anteriores não podem ser alteradas.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS monthly_goals_prevent_past_changes ON public.monthly_goals;
CREATE TRIGGER monthly_goals_prevent_past_changes
BEFORE INSERT OR UPDATE ON public.monthly_goals
FOR EACH ROW EXECUTE FUNCTION public.prevent_past_monthly_goal_changes();
