import { useState } from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** Typeable multi-select for neighborhoods. When `options` is non-empty (a
 * curated list is known for the selected city) it renders a searchable
 * checklist with removable chips; otherwise it falls back to a plain
 * free-text input, since only a handful of cities have a curated list. */
export function NeighborhoodMultiSelect({
  options,
  value,
  onChange,
  placeholder = "Todos os bairros",
}: {
  options: string[];
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);

  if (!options.length) {
    return (
      <Input
        value={value[0] ?? ""}
        onChange={(e) => onChange(e.target.value.trim() ? [e.target.value] : [])}
        placeholder="Digite o bairro"
        className="h-11 rounded-xl"
      />
    );
  }

  function toggle(option: string) {
    onChange(value.includes(option) ? value.filter((item) => item !== option) : [...value, option]);
  }

  return (
    <div className="space-y-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="h-11 w-full justify-between rounded-xl px-3 font-normal"
          >
            <span className={cn("truncate text-left", !value.length && "text-muted-foreground")}>
              {value.length ? `${value.length} bairro${value.length > 1 ? "s" : ""} selecionado${value.length > 1 ? "s" : ""}` : placeholder}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command>
            <CommandInput placeholder="Buscar bairro..." />
            <CommandList>
              <CommandEmpty>Nenhum bairro encontrado.</CommandEmpty>
              <CommandGroup>
                {options.map((option) => {
                  const selected = value.includes(option);
                  return (
                    <CommandItem key={option} value={option} onSelect={() => toggle(option)}>
                      <Check className={cn("size-4", selected ? "opacity-100" : "opacity-0")} />
                      {option}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {value.length ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((item) => (
            <span key={item} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-[11px] font-semibold text-secondary-foreground">
              {item}
              <button type="button" onClick={() => toggle(item)} className="rounded-full text-muted-foreground hover:text-foreground" aria-label={`Remover ${item}`}>
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
