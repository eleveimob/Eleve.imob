-- Pedido do usuário: o gerente vê no dashboard o ranking da imobiliária inteira (todos os corretores), como o gestor.
-- Substitui o recorte por equipe de 20261202110000. A função só é usada pelos rankings de vendas, de locações e "sua posição";
-- sem recorte (NULL) eles voltam a considerar todos. Nada muda nas demais telas de equipe (Gerências, aprovação de vendas).
CREATE OR REPLACE FUNCTION public.eleve_ranking_scope()
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  SELECT NULL::uuid[]
$$;
