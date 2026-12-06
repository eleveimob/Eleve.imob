DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.brokers'::regclass AND tgname='brokers_touch') THEN
    CREATE TRIGGER brokers_touch BEFORE UPDATE ON public.brokers
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.sales'::regclass AND tgname='sales_touch') THEN
    CREATE TRIGGER sales_touch BEFORE UPDATE ON public.sales
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.monthly_goals'::regclass AND tgname='monthly_goals_touch') THEN
    CREATE TRIGGER monthly_goals_touch BEFORE UPDATE ON public.monthly_goals
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.property_captures'::regclass AND tgname='property_captures_touch') THEN
    CREATE TRIGGER property_captures_touch BEFORE UPDATE ON public.property_captures
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.opportunities'::regclass AND tgname='opportunities_touch') THEN
    CREATE TRIGGER opportunities_touch BEFORE UPDATE ON public.opportunities
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.company_monthly_goals'::regclass AND tgname='company_monthly_goals_touch') THEN
    CREATE TRIGGER company_monthly_goals_touch BEFORE UPDATE ON public.company_monthly_goals
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.financial_payments'::regclass AND tgname='financial_payments_touch') THEN
    CREATE TRIGGER financial_payments_touch BEFORE UPDATE ON public.financial_payments
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.financial_expenses'::regclass AND tgname='financial_expenses_touch') THEN
    CREATE TRIGGER financial_expenses_touch BEFORE UPDATE ON public.financial_expenses
    FOR EACH ROW EXECUTE FUNCTION public.touch_financial_expense_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.broker_private_details'::regclass AND tgname='broker_private_touch') THEN
    CREATE TRIGGER broker_private_touch BEFORE UPDATE ON public.broker_private_details
    FOR EACH ROW EXECUTE FUNCTION public.touch_broker_private_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.appointments'::regclass AND tgname='appointments_updated_at') THEN
    CREATE TRIGGER appointments_updated_at BEFORE UPDATE ON public.appointments
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.push_subscriptions'::regclass AND tgname='push_subscriptions_updated_at') THEN
    CREATE TRIGGER push_subscriptions_updated_at BEFORE UPDATE ON public.push_subscriptions
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.personal_expenses'::regclass AND tgname='personal_expenses_touch') THEN
    CREATE TRIGGER personal_expenses_touch BEFORE UPDATE ON public.personal_expenses
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.personal_incomes'::regclass AND tgname='personal_incomes_touch') THEN
    CREATE TRIGGER personal_incomes_touch BEFORE UPDATE ON public.personal_incomes
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.meeting_agendas'::regclass AND tgname='meeting_agendas_touch') THEN
    CREATE TRIGGER meeting_agendas_touch BEFORE UPDATE ON public.meeting_agendas
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.meeting_agenda_items'::regclass AND tgname='meeting_agenda_items_touch') THEN
    CREATE TRIGGER meeting_agenda_items_touch BEFORE UPDATE ON public.meeting_agenda_items
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.company_rules'::regclass AND tgname='company_rules_touch') THEN
    CREATE TRIGGER company_rules_touch BEFORE UPDATE ON public.company_rules
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.purchase_proposals'::regclass AND tgname='purchase_proposals_touch') THEN
    CREATE TRIGGER purchase_proposals_touch BEFORE UPDATE ON public.purchase_proposals
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.useful_links'::regclass AND tgname='useful_links_touch') THEN
    CREATE TRIGGER useful_links_touch BEFORE UPDATE ON public.useful_links
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.monthly_goals'::regclass AND tgname='monthly_goals_prevent_past_changes') THEN
    CREATE TRIGGER monthly_goals_prevent_past_changes BEFORE UPDATE OR DELETE ON public.monthly_goals
    FOR EACH ROW EXECUTE FUNCTION public.prevent_past_monthly_goal_changes();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.company_monthly_goals'::regclass AND tgname='company_monthly_goals_prevent_past_changes') THEN
    CREATE TRIGGER company_monthly_goals_prevent_past_changes BEFORE UPDATE OR DELETE ON public.company_monthly_goals
    FOR EACH ROW EXECUTE FUNCTION public.prevent_past_company_goal_changes();
  END IF;
END $tr$;
DO $tr$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.attendance_entries'::regclass AND tgname='attendance_status_log') THEN
    CREATE TRIGGER attendance_status_log AFTER INSERT OR UPDATE OF status ON public.attendance_entries
    FOR EACH ROW EXECUTE FUNCTION public.log_attendance_status();
  END IF;
END $tr$;
