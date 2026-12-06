import { Monitor, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { THEME_OPTIONS, type ThemePreference } from "@/lib/theme";
import { useThemePreference } from "@/lib/themeSync";
import { cn } from "@/lib/utils";

const ICONS: Record<ThemePreference, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

/** Escolha individual de aparência: Claro, Escuro ou Automático. Vale na hora, neste aparelho e no perfil. */
export function AppearanceChooser() {
  const { preference, choose } = useThemePreference();
  return (
    <div role="radiogroup" aria-label="Aparência do sistema" className="grid w-full gap-2 sm:grid-cols-3">
      {THEME_OPTIONS.map((option) => {
        const Icon = ICONS[option.value];
        const active = preference === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={async () => {
              const saved = await choose(option.value);
              if (saved) toast.success(`Aparência: ${option.label}.`);
              else toast.message("Aparência aplicada neste aparelho. Não consegui salvar no seu perfil agora.");
            }}
            className={cn(
              "flex min-h-[44px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2",
              active ? "border-accent bg-accent/10 text-foreground ring-1 ring-accent" : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            <Icon className={cn("size-4 shrink-0", active ? "text-accent" : "text-muted-foreground")} aria-hidden />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{option.label}</span>
              <span className="block text-[11px] leading-snug text-muted-foreground">{option.description}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
