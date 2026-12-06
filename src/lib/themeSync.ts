import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { applyTheme, normalizeTheme, readStoredTheme, storeAndApplyTheme, THEME_EVENT, type ThemePreference } from "@/lib/theme";

const db = supabase as any;

/** Mantém o documento no tema escolhido e reage à troca de tema do sistema quando a escolha é "Automático". */
export function useThemeWatcher() {
  useEffect(() => {
    applyTheme(readStoredTheme());
    const media = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    const onSystem = () => { if (readStoredTheme() === "system") applyTheme("system"); };
    media?.addEventListener?.("change", onSystem);
    return () => media?.removeEventListener?.("change", onSystem);
  }, []);
}

/** Dentro do sistema: a escolha salva no perfil vale em qualquer aparelho e atualiza o cache do navegador. */
export function useProfileThemeSync() {
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) return;
        const { data } = await db.from("profiles").select("theme_preference").eq("id", auth.user.id).maybeSingle();
        if (cancelled || !data?.theme_preference) return;
        const saved = normalizeTheme(data.theme_preference);
        // Perfil nunca foi ajustado ("system" é o padrão) e este navegador já tem uma escolha: mantém a do navegador.
        if (saved === "system" && readStoredTheme() !== "system") return;
        if (saved !== readStoredTheme()) storeAndApplyTheme(saved);
      } catch { /* sem rede: segue com a escolha do navegador */ }
    })();
    return () => { cancelled = true; };
  }, []);
}

/** Escolha atual + função para trocar: aplica na hora, guarda no navegador e no perfil. */
export function useThemePreference() {
  const [preference, setPreference] = useState<ThemePreference>(() => readStoredTheme());
  useEffect(() => {
    const onChange = () => setPreference(readStoredTheme());
    window.addEventListener(THEME_EVENT, onChange);
    return () => window.removeEventListener(THEME_EVENT, onChange);
  }, []);
  const choose = useCallback(async (next: ThemePreference): Promise<boolean> => {
    storeAndApplyTheme(next);
    setPreference(next);
    try {
      const { error } = await db.rpc("set_my_theme_preference", { _theme: next });
      return !error;
    } catch { return false; }
  }, []);
  return { preference, choose };
}
