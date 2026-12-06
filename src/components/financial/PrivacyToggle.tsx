import { Eye, EyeOff } from "lucide-react";
import { usePrivacyMode } from "@/lib/privacyMode";

/** Olho discreto que esconde ou mostra todos os valores do Financeiro. */
export function PrivacyToggle({ className = "" }: { className?: string }) {
  const { hidden, toggle } = usePrivacyMode();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={hidden}
      aria-label={hidden ? "Mostrar valores" : "Ocultar valores"}
      title={hidden ? "Mostrar valores" : "Ocultar valores"}
      className={`inline-flex size-11 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400 ${className}`}
      data-testid="privacy-toggle"
    >
      {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  );
}
