// Base das datas do financeiro (vencimento × caixa): uma só escolha para a página inteira (resumo, lançamentos, relatórios),
// guardada neste aparelho. Sem armazenamento disponível, vale só até fechar a página.
import { useCallback, useSyncExternalStore } from "react";
import type { DateBase } from "@/lib/ledger/types";

const KEY = "eleve-finance-date-base";
const listeners = new Set<() => void>();
let memory: DateBase = "vencimento";

function read(): DateBase {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "caixa" || saved === "vencimento") return saved;
  } catch {
    /* sem armazenamento: usa a memória */
  }
  return memory;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useDateBase(): [DateBase, (next: DateBase) => void] {
  const base = useSyncExternalStore(subscribe, read, () => "vencimento" as DateBase);
  const set = useCallback((next: DateBase) => {
    memory = next;
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      /* idem */
    }
    listeners.forEach((listener) => listener());
  }, []);
  return [base, set];
}
