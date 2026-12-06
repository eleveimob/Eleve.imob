import * as React from "react";
import { Loader2 } from "lucide-react";

import { Input } from "@/components/ui/input";
import { fieldMessageId } from "@/components/ui/form-layout";
import { maskCep, isValidCep } from "@/lib/brMasks";
import { cepStatusMessage, lookupCepDetailed, type CepAddress, type CepLookupResult } from "@/lib/cep";
import { cn } from "@/lib/utils";

type Props = Omit<React.ComponentProps<typeof Input>, "onChange" | "value" | "type"> & {
  value: string;
  onValueChange: (value: string) => void;
  /** Recebe o endereço encontrado; quem usa decide o que preencher (o usuário continua podendo editar). */
  onAddress: (address: CepAddress) => void;
};

/**
 * CEP com máscara e busca de endereço (ViaCEP, com BrasilAPI de reserva) ao completar 8 números.
 * Só o CEP é consultado; falha de rede nunca bloqueia o preenchimento manual.
 */
export const CepField = React.forwardRef<HTMLInputElement, Props>(({ value, onValueChange, onAddress, className, id, onBlur, ...props }, ref) => {
  const generatedId = React.useId();
  const fieldId = id ?? generatedId;
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<CepLookupResult | null>(null);
  const [touched, setTouched] = React.useState(false);
  const latest = React.useRef("");

  async function change(raw: string) {
    const masked = maskCep(raw);
    onValueChange(masked);
    setResult(null);
    const digits = masked.replace(/\D/g, "");
    latest.current = digits;
    if (digits.length !== 8 || !isValidCep(digits)) { setBusy(false); return; }
    setBusy(true);
    const found = await lookupCepDetailed(digits);
    if (latest.current !== digits) return; // o CEP mudou durante a consulta: descarta a resposta antiga
    setBusy(false);
    setResult(found);
    if (found.status === "found") onAddress(found.address);
  }

  const invalid = touched && value.replace(/\D/g, "").length > 0 && !isValidCep(value);
  const message = invalid ? "CEP inválido: são 8 números." : cepStatusMessage(result);
  const isError = invalid || result?.status === "unavailable" || result?.status === "offline";
  return (
    <div>
      <div className="relative">
        <Input
          {...props}
          ref={ref}
          id={fieldId}
          type="text"
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder={props.placeholder ?? "00000-000"}
          value={maskCep(value)}
          aria-invalid={invalid || undefined}
          aria-describedby={message ? fieldMessageId(fieldId, "erro") : undefined}
          onChange={(event) => void change(event.target.value)}
          onBlur={(event) => { setTouched(true); onBlur?.(event); }}
          className={cn(invalid && "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20", busy && "pr-9", className)}
        />
        {busy ? <Loader2 aria-label="Buscando endereço" className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground motion-reduce:animate-none" /> : null}
      </div>
      {message ? <p id={fieldMessageId(fieldId, "erro")} role={isError ? "alert" : "status"} className={cn("mt-1.5 text-xs", isError ? "font-medium text-destructive" : "text-muted-foreground")}>{message}</p> : null}
    </div>
  );
});
CepField.displayName = "CepField";
