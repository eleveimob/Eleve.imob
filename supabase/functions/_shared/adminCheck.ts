// Confere se um usuário é gestor (admin) APROVADO, para Edge Functions com cliente service_role.
// public.is_admin(_user_id) compara com auth.uid(), que é vazio no service_role: chamá-la por aqui dá sempre falso (gestor nunca reconhecido).
// Aqui o papel e o perfil são lidos direto, com o id já validado pelo JWT (mesma regra do upload-document e do whatsapp-bot).
// deno-lint-ignore no-explicit-any
export async function isApprovedAdmin(admin: any, userId: string): Promise<boolean> {
  const [{ data: profile }, { data: role }] = await Promise.all([
    admin.from("profiles").select("approved, access_status").eq("id", userId).maybeSingle(),
    admin.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
  ]);
  return profile?.approved === true && profile.access_status === "approved" && role?.role === "admin";
}
