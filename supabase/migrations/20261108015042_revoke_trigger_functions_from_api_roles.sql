-- Funções de gatilho não precisam de EXECUTE para anon/authenticated; chamá-las via RPC não tem uso legítimo.
REVOKE ALL ON FUNCTION public.property_captures_approval_audit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.property_captures_approval_guard() FROM PUBLIC, anon, authenticated;
