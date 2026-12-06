import { forwardRef, useRef } from "react";
import { Input } from "@/components/ui/input";
import { digitsToMoneyMask, digitsToPercentMask, pastedMoneyToMask, pastedPercentToMask } from "@/lib/moneyText";
import { cn } from "@/lib/utils";

type MaskedProps = Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> & {
  value: string;
  onChange: (value: string) => void;
};

function useMaskedField(mask: (digits: string) => string, paste: (text: string) => string, onChange: (value: string) => void, forwarded: React.ForwardedRef<HTMLInputElement>) {
  const inner = useRef<HTMLInputElement | null>(null);
  const setRef = (node: HTMLInputElement | null) => {
    inner.current = node;
    if (typeof forwarded === "function") forwarded(node);
    else if (forwarded) forwarded.current = node;
  };
  // A máscara cresce pela direita (caixa registradora): o cursor fica sempre no fim, onde o usuário digita e apaga.
  const caretToEnd = () => requestAnimationFrame(() => {
    const node = inner.current;
    if (node && document.activeElement === node) node.setSelectionRange(node.value.length, node.value.length);
  });
  return {
    setRef,
    handleChange: (event: React.ChangeEvent<HTMLInputElement>) => { onChange(mask(event.target.value.replace(/\D/g, ""))); caretToEnd(); },
    handlePaste: (event: React.ClipboardEvent<HTMLInputElement>) => {
      const text = event.clipboardData.getData("text");
      const next = paste(text);
      event.preventDefault();
      if (next) onChange(next);
      caretToEnd();
    },
  };
}

/** Campo de valor em reais: "R$" fixo e máscara em tempo real (1.250.000,00). Aceita colar "1.250.000", "1250000,5" ou "R$ 1.250.000,00".
 * `value`/`onChange` carregam o texto formatado (sem "R$"); `parseCurrencyInput` converte para número sem perder centavos. */
export const CurrencyInput = forwardRef<HTMLInputElement, MaskedProps>(function CurrencyInput({ value, onChange, className, placeholder, ...props }, ref) {
  const field = useMaskedField(digitsToMoneyMask, pastedMoneyToMask, onChange, ref);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-muted-foreground">R$</span>
      <Input {...props} ref={field.setRef} value={value} onChange={field.handleChange} onPaste={field.handlePaste} inputMode="numeric" autoComplete="off" placeholder={placeholder ?? "0,00"} className={cn("pl-9 tabular-nums", className)} />
    </div>
  );
});

/** Campo de percentual com 2 casas ("6,00 %"), de 0 a 100. */
export const PercentInput = forwardRef<HTMLInputElement, MaskedProps & { max?: number }>(function PercentInput({ value, onChange, className, placeholder, max = 100, ...props }, ref) {
  const field = useMaskedField((digits) => digitsToPercentMask(digits, max), (text) => pastedPercentToMask(text, max), onChange, ref);
  return (
    <div className="relative">
      <Input {...props} ref={field.setRef} value={value} onChange={field.handleChange} onPaste={field.handlePaste} inputMode="numeric" autoComplete="off" placeholder={placeholder ?? "0,00"} className={cn("pr-9 tabular-nums", className)} />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-semibold text-muted-foreground">%</span>
    </div>
  );
});
