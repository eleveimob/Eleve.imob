// Modo privacidade do Financeiro: esconde os valores na tela (útil para mostrar o celular ao cliente).
// A escolha fica guardada por usuário neste aparelho; sem armazenamento disponível, só vale até fechar a página.
import { useCallback, useSyncExternalStore } from "react";
import { brl } from "@/lib/format";
import { useCurrentAccess } from "@/lib/management";

export const MASK = "R$ ••••";

const listeners = new Set<() => void>();
const memory = new Map<string, boolean>();
const storageKey = (userId: string) => `eleve-privacy-mode:${userId}`;

function read(userId: string): boolean {
  try {
    const saved = window.localStorage.getItem(storageKey(userId));
    if (saved !== null) return saved === "1";
  } catch {
    /* sem armazenamento: usa a memória */
  }
  return memory.get(userId) ?? false;
}

function write(userId: string, hidden: boolean) {
  memory.set(userId, hidden);
  try {
    window.localStorage.setItem(storageKey(userId), hidden ? "1" : "0");
  } catch {
    /* idem */
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Valores ocultos? e como alternar. Antes de saber quem é o usuário, esconde (o mais seguro). */
export function usePrivacyMode() {
  const userId = useCurrentAccess().data?.userId ?? "";
  const hidden = useSyncExternalStore(
    subscribe,
    () => (userId ? read(userId) : true),
    () => true,
  );
  const toggle = useCallback(() => {
    if (userId) write(userId, !read(userId));
  }, [userId]);
  return { hidden, toggle };
}

/** Formata em reais ou devolve a máscara quando o modo privacidade está ligado. */
export function useMoney(): (value: number) => string {
  const { hidden } = usePrivacyMode();
  return (value: number) => (hidden ? MASK : brl(value));
}
