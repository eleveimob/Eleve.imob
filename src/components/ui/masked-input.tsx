import * as React from "react";

import { Input } from "@/components/ui/input";
import { MASKS, maskError, type MaskKind } from "@/lib/brMasks";
import { cn } from "@/lib/utils";

type Props = Omit<React.ComponentProps<typeof Input>, "onChange" | "value" | "type"> & {
  kind: MaskKind;
  value: string;
  onValueChange: (value: string) => void;
};

/**
 * Campo com máscara brasileira (CPF, CNPJ, CEP, telefone) e erro embaixo, ligado ao campo por aria-describedby.
 * A máscara é aplicada enquanto digita; o erro só aparece depois que a pessoa sai do campo.
 */
export const MaskedInput = React.forwardRef<HTMLInputElement, Props>(({ kind, value, onValueChange, className, id, onBlur, ...props }, ref) => {
  const [touched, setTouched] = React.useState(false);
  const generatedId = React.useId();
  const fieldId = id ?? generatedId;
  const error = touched ? maskError(kind, value) : null;
  const config = MASKS[kind];
  return (
    <div>
      <Input
        {...props}
        ref={ref}
        id={fieldId}
        type="text"
        inputMode={config.inputMode}
        autoComplete={props.autoComplete ?? "off"}
        placeholder={props.placeholder ?? config.placeholder}
        value={config.mask(value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-erro` : undefined}
        onChange={(event) => onValueChange(config.mask(event.target.value))}
        onBlur={(event) => { setTouched(true); onBlur?.(event); }}
        className={cn(error && "border-rose-400 focus-visible:border-rose-500 focus-visible:ring-rose-500/15", className)}
      />
      {error ? <p id={`${fieldId}-erro`} role="alert" className="mt-1 text-[11px] font-semibold text-rose-700">{error}</p> : null}
    </div>
  );
});
MaskedInput.displayName = "MaskedInput";
