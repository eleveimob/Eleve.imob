/** Preferências deste navegador (guardadas localmente) e eventos para aplicá-las na hora. */
export const PREF_SALE_POPUPS = "eleve:pref:sale-popups";
export const SIDEBAR_PREF_KEY = "eleve:desktop-sidebar-visible";
export const SIDEBAR_PREF_EVENT = "eleve:sidebar-pref";
export const ACCOUNT_PHOTO_EVENT = "eleve:account-photo";
export const ACCOUNT_PASSWORD_EVENT = "eleve:account-password";

export function readPref(key: string, fallback = "") {
  try { return window.localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

export function writePref(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* armazenamento indisponível */ }
}

export function salePopupsEnabled() {
  return readPref(PREF_SALE_POPUPS, "on") !== "off";
}

/** Página que abre depois do login. */
export const PREF_START_PAGE = "eleve:pref:start-page";
export const START_PAGES = [
  { path: "/dashboard", label: "Dashboard", managerOnly: false },
  { path: "/vendas", label: "Cadastro de vendas", managerOnly: false },
  { path: "/propostas", label: "Cadastro de propostas", managerOnly: false },
  { path: "/captacoes", label: "Captações", managerOnly: false },
  { path: "/financeiro", label: "Financeiro", managerOnly: false },
  { path: "/roleta", label: "Roleta", managerOnly: true },
] as const;

export function startPagePath() {
  const saved = readPref(PREF_START_PAGE, "/dashboard");
  return (START_PAGES.some((page) => page.path === saved) ? saved : "/dashboard") as "/dashboard";
}

/** Dados do corretor para preencher documentos (termo de vistoria e afins). */
export const PREF_DOC_PROFILE = "eleve:pref:doc-profile";
export type DocProfile = { name?: string; cpf?: string; creci?: string };

export function readDocProfile(): DocProfile {
  try { return JSON.parse(readPref(PREF_DOC_PROFILE, "{}")) as DocProfile; } catch { return {}; }
}

export function writeDocProfile(profile: DocProfile) {
  writePref(PREF_DOC_PROFILE, JSON.stringify(profile));
}

/** Cidade que já vem escolhida na descrição de imóvel. */
export const PREF_DEFAULT_CITY = "eleve:pref:default-city";
