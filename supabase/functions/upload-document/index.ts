import { createClient } from "npm:@supabase/supabase-js@2.114.0";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
const BUCKET = "eleve-documents";
const MAX_BYTES = 50 * 1024 * 1024;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json" },
  });
}

function documentMimeType(file: File) {
  const extension = file.name.split(".").pop()?.trim().toLowerCase() ?? "";
  if (extension === "dwf") return "model/vnd.dwf";
  if (extension === "dwfx") return "model/vnd.dwfx+xps";
  if (extension === "dwg") return "image/vnd.dwg";
  if (extension === "dxf") return "image/vnd.dxf";
  if (extension === "docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (extension === "doc") return "application/msword";
  if (extension === "pdf") return "application/pdf";
  return file.type || "application/octet-stream";
}

function safeStorageName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "arquivo";
}

async function caller(request: Request) {
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;

  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;

  // A autorização deve seguir a regra de acesso do próprio projeto.
  // Não dependemos mais de um e-mail fixo, o que também evita divergências
  // entre Test/Live no Lovable Cloud.
  // O cliente service_role não executa is_admin() com auth.uid() do usuário.
  // Verificar o papel real e o perfil aprovado pelo ID do token validado.
  const [{ data: profile, error: profileError }, { data: role, error: roleError }] = await Promise.all([
    db.from("profiles").select("approved,access_status").eq("id", data.user.id).maybeSingle(),
    db.from("user_roles").select("role").eq("user_id", data.user.id).eq("role", "admin").maybeSingle(),
  ]);
  if (profileError || roleError || profile?.approved !== true ||
      profile?.access_status !== "approved" || role?.role !== "admin") return null;

  return data.user;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Armazenamento de documentos não configurado no Supabase ELEVE." }, 503);

  const user = await caller(request);
  if (!user) return json({ error: "Somente o gestor pode enviar documentos." }, 403);

  try {
    const form = await request.formData();
    const value = form.get("file");
    if (!(value instanceof File)) return json({ error: "Arquivo não informado." }, 400);
    if (value.size <= 0) return json({ error: "O arquivo está vazio." }, 400);
    if (value.size > MAX_BYTES) return json({ error: "O arquivo ultrapassa o limite de 50 MB." }, 413);

    const id = crypto.randomUUID();
    const storagePath = `${id}/${safeStorageName(value.name)}`;
    const mimeType = documentMimeType(value);

    const { error: uploadError } = await db.storage.from(BUCKET).upload(storagePath, value, {
      contentType: mimeType,
      cacheControl: "3600",
      upsert: false,
    });

    if (uploadError) {
      console.error("Falha ao gravar documento no Storage", uploadError);
      return json({ error: uploadError.message }, 400);
    }

    const { data, error: rowError } = await db
      .from("document_files")
      .insert({
        id,
        name: value.name,
        storage_path: storagePath,
        mime_type: mimeType,
        size_bytes: value.size,
        uploaded_by: user.id,
      })
      .select("id,name,storage_path,mime_type,size_bytes,created_at")
      .single();

    if (rowError) {
      await db.storage.from(BUCKET).remove([storagePath]);
      console.error("Falha ao registrar documento", rowError);
      return json({ error: rowError.message }, 400);
    }

    return json({ document: data });
  } catch (error) {
    console.error("Falha no upload documental na ELEVE", error);
    return json({
      error: error instanceof Error ? error.message : "Falha no upload do documento.",
    }, 500);
  }
});
