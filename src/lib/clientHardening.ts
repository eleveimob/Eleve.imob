/**
 * Desestímulo a cópia do código-fonte e a engenharia reversa casual (somente em produção).
 * Não é barreira de segurança real (o navegador é de quem o usa): a proteção de verdade está no
 * banco (RLS), nas funções do servidor e nos cabeçalhos de segurança. Texto digitável e campos de
 * formulário continuam livres, para não atrapalhar o trabalho.
 */
let done = false;

const isEditable = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  return Boolean(el?.closest?.("input,textarea,select,[contenteditable='true'],[contenteditable='']"));
};

export function installClientHardening() {
  if (done || typeof window === "undefined" || !import.meta.env.PROD) return;
  done = true;

  // Botão direito fora de campos de texto (esconde "Inspecionar" e "Ver código-fonte").
  document.addEventListener("contextmenu", (event) => { if (!isEditable(event.target)) event.preventDefault(); }, true);

  // Atalhos de DevTools / ver código-fonte / salvar página.
  document.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    const devtools = key === "f12"
      || (mod && event.shiftKey && ["i", "j", "c", "k"].includes(key))
      || (event.metaKey && event.altKey && ["i", "j", "c", "u"].includes(key));
    const viewSource = mod && ["u", "s"].includes(key) && !event.shiftKey && !isEditable(event.target);
    if (devtools || viewSource) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  // Arrastar imagens/links para fora da página. Elementos que o próprio sistema marca como arrastáveis
  // (draggable="true": cartões do kanban, campos da assinatura, o favorito do captador) continuam funcionando.
  document.addEventListener("dragstart", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[draggable="true"]')) return;
    if (!isEditable(event.target)) event.preventDefault();
  }, true);

  // Aviso contra "self-XSS": golpistas pedem para colar código no console.
  try {
    console.log("%cPARE!", "color:#d92d20;font:800 42px system-ui");
    console.log("%cEste recurso do navegador é para desenvolvedores. Se alguém pediu para você colar algo aqui, é golpe e pode dar acesso à sua conta ELEVE.", "font:600 15px system-ui");
  } catch { /* console indisponível */ }
}
