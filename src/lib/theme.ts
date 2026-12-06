// Aparência da interface: claro, escuro ou automático (segue o sistema). Cada pessoa escolhe a sua.
// A escolha fica no navegador (aplicada antes da primeira pintura, sem "piscada" branca) e no perfil (vale em qualquer aparelho).
// O tema vale só para a interface: PDFs, contratos e documentos gerados continuam sempre claros.

export type ThemePreference = "light" | "dark" | "system";
export const THEME_STORAGE_KEY = "eleve-theme";
export const THEME_EVENT = "eleve-theme-change";
export const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string; description: string }> = [
  { value: "light", label: "Claro", description: "Fundo claro, como sempre foi." },
  { value: "dark", label: "Escuro", description: "Grafite escuro com destaque laranja, mais confortável à noite." },
  { value: "system", label: "Automático", description: "Segue o tema do seu aparelho." },
];

export function normalizeTheme(value: unknown): ThemePreference {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

/** Tema efetivo (claro ou escuro) para uma preferência e o estado do sistema. */
export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): "light" | "dark" {
  return preference === "system" ? (systemPrefersDark ? "dark" : "light") : preference;
}

/**
 * Script que roda no <head> antes da primeira pintura: lê a escolha salva e já marca <html> com a classe "dark",
 * o atributo data-theme e o color-scheme (campos, barras de rolagem e menus nativos). Falha em silêncio.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var k="${THEME_STORAGE_KEY}",p=null;try{p=localStorage.getItem(k)}catch(e){}if(p!=="light"&&p!=="dark"&&p!=="system")p="system";var d=p==="dark"||(p==="system"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.setAttribute("data-theme",d?"dark":"light");r.style.colorScheme=d?"dark":"light";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",d?"#171717":"#050b16")}catch(e){}})();`;

export function readStoredTheme(): ThemePreference {
  try { return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY)); } catch { return "system"; }
}

/** Aplica o tema no documento (classe, atributo, color-scheme e cor da barra do navegador). */
export function applyTheme(preference: ThemePreference): "light" | "dark" {
  const systemDark = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const effective = resolveTheme(preference, systemDark);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.toggle("dark", effective === "dark");
    root.setAttribute("data-theme", effective);
    root.style.colorScheme = effective;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", effective === "dark" ? "#171717" : "#050b16");
  }
  return effective;
}

/** Guarda a escolha no navegador e aplica na hora. */
export function storeAndApplyTheme(preference: ThemePreference) {
  try { window.localStorage.setItem(THEME_STORAGE_KEY, preference); } catch { /* sem armazenamento: vale só nesta sessão */ }
  const effective = applyTheme(preference);
  try { window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { preference, effective } })); } catch { /* ambiente sem eventos */ }
  return effective;
}
