import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

/**
 * Seleção de vários corretores em lista recolhível (cada linha com alvo de toque de 44px no celular).
 * `id` vai no resumo para o formulário poder levar o foco até aqui quando houver erro.
 */
export function BrokerMultiPicker({
  id, label, brokers, selected, onChange, exclude = [], className,
}: {
  id?: string;
  label: string;
  brokers: Array<{ id: string; name: string }>;
  selected: string[];
  onChange: (ids: string[]) => void;
  exclude?: string[];
  className?: string;
}) {
  const options = brokers.filter((b) => !exclude.includes(b.id));
  const chosen = options.filter((b) => selected.includes(b.id));
  return (
    <details className={cn("group rounded-xl border border-input bg-card", className)}>
      <summary id={id} className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl p-3 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span>{label}</span>
        <span className="text-xs font-normal text-muted-foreground">{chosen.length ? `${chosen.length} selecionado(s)` : "Selecionar ▾"}</span>
        {chosen.length ? <span className="w-full break-words text-xs font-normal text-muted-foreground">{chosen.map((b) => b.name).join(", ")}</span> : null}
      </summary>
      <div className="grid max-h-56 gap-1 overflow-y-auto border-t border-border p-2 sm:grid-cols-2">
        {options.map((b) => (
          <label key={b.id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm hover:bg-secondary/40 sm:min-h-9">
            <Checkbox
              className="size-4 shrink-0"
              checked={selected.includes(b.id)}
              onCheckedChange={(yes) => onChange(yes === true ? [...selected, b.id] : selected.filter((other) => other !== b.id))}
            />
            <span className="min-w-0 truncate" title={b.name}>{b.name}</span>
          </label>
        ))}
        {!options.length ? <p className="p-2 text-xs text-muted-foreground">Nenhum corretor disponível</p> : null}
      </div>
    </details>
  );
}
