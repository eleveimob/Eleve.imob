-- Funções de gatilho não precisam de EXECUTE para anon/authenticated; chamá-las via RPC não tem uso legítimo.
DO $g$ BEGIN IF to_regprocedure('public.property_captures_approval_audit()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.property_captures_approval_audit() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
DO $g$ BEGIN IF to_regprocedure('public.property_captures_approval_guard()') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.property_captures_approval_guard() FROM PUBLIC, anon, authenticated'; END IF; END $g$;
