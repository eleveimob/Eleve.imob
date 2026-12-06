// Client-side Supabase setup. Configure the user's own project through local environment variables.
// This copy intentionally contains no project URL or publishable key.
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

const viteEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
const configuredUrl = viteEnv?.VITE_SUPABASE_URL?.trim() ?? "";
const configuredPublishableKey = viteEnv?.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
const hasSupabaseConfiguration = Boolean(configuredUrl && configuredPublishableKey);

// Local fallback prevents accidental network access to any real Supabase project in this workspace.
const SUPABASE_URL = configuredUrl || "http://127.0.0.1:54321";
const SUPABASE_PUBLISHABLE_KEY = configuredPublishableKey || "local-preview-disabled";

/** Shows a setup message when the user has not configured their own Supabase project. */
export function supabaseSetupIssue(): string | null {
  return hasSupabaseConfiguration
    ? null
    : "Supabase ainda não foi configurado nesta cópia. Use seu próprio arquivo .env.local; nenhum dado conectado será acessado.";
}

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: typeof window !== "undefined" ? window.localStorage : undefined,
    persistSession: hasSupabaseConfiguration,
    autoRefreshToken: hasSupabaseConfiguration,
  },
});
