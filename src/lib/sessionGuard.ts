/**
 * Proteções de sessão no navegador:
 *  - freio progressivo nas tentativas erradas de login (a cada erro além do 3º, a espera dobra, até 15 minutos);
 *  - saída automática da conta depois de um tempo sem uso (computadores compartilhados).
 * São camadas extras: o limite de tentativas de verdade continua no servidor de login.
 */

const FAILS_KEY = "eleve:login-fails";
const FREE_ATTEMPTS = 3;
const MAX_WAIT_MS = 15 * 60_000;

type Fails = { count: number; until: number };

function read(): Fails {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(FAILS_KEY) ?? "null") as Fails | null;
    if (parsed && Number.isFinite(parsed.count) && Number.isFinite(parsed.until)) return parsed;
  } catch { /* storage indisponível */ }
  return { count: 0, until: 0 };
}

function write(value: Fails) {
  try { window.localStorage.setItem(FAILS_KEY, JSON.stringify(value)); } catch { /* sem storage: só perde o freio local */ }
}

/** Segundos que ainda faltam para poder tentar de novo (0 = liberado). */
export function loginWaitSeconds(now = Date.now()): number {
  const { until } = read();
  return until > now ? Math.ceil((until - now) / 1000) : 0;
}

export function registerLoginFailure(now = Date.now()) {
  const current = read();
  const count = current.count + 1;
  const wait = count > FREE_ATTEMPTS ? Math.min(MAX_WAIT_MS, 15_000 * 2 ** (count - FREE_ATTEMPTS - 1)) : 0;
  write({ count, until: wait ? now + wait : 0 });
  return { count, waitSeconds: Math.ceil(wait / 1000) };
}

export function registerLoginSuccess() {
  write({ count: 0, until: 0 });
}

export const IDLE_LIMIT_MS = 3 * 60 * 60_000;

/** Chama `onIdle` quando passa o limite sem toque, tecla, rolagem ou movimento. Devolve a função que desliga a vigia. */
export function watchIdle(onIdle: () => void, limitMs = IDLE_LIMIT_MS): () => void {
  let last = Date.now();
  const mark = () => { last = Date.now(); };
  const events = ["pointerdown", "keydown", "scroll", "touchstart", "mousemove"] as const;
  events.forEach((name) => window.addEventListener(name, mark, { passive: true }));
  const timer = window.setInterval(() => { if (Date.now() - last >= limitMs) onIdle(); }, 30_000);
  return () => {
    events.forEach((name) => window.removeEventListener(name, mark));
    window.clearInterval(timer);
  };
}
