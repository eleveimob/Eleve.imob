// Campos reutilizáveis da ficha de contrato: rótulo, máscara, erro, dinheiro e endereço. Mobile primeiro (um por linha, depois grade).
import type { ReactNode } from "react";
import { CurrencyInput, PercentInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatCentsBR, parseMoneyToCents } from "@/lib/moneyText";
import { maskCEP } from "@/lib/contractSheet/validators";
import type { Address } from "@/lib/contractSheet/types";

export function Field({
  label,
  hint,
  error,
  badge,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  badge?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={cn("grid gap-1 text-sm", className)}>
      <span className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {label}
        {badge}
      </span>
      {children}
      {error ? (
        <span className="text-xs font-medium text-destructive">{error}</span>
      ) : hint ? (
        <span className="text-xs text-muted-foreground">{hint}</span>
      ) : null}
    </label>
  );
}

/** Selo "conferir": o dado veio de leitura automática e ainda não foi confirmado. */
export const ReviewBadge = ({ text = "Conferir" }: { text?: string }) => (
  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-black uppercase text-accent">
    {text}
  </span>
);

export function TextField({
  label,
  value,
  onChange,
  mask,
  error,
  hint,
  badge,
  className,
  placeholder,
  inputMode,
  maxLength = 200,
  testId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  mask?: (value: string) => string;
  error?: string | null;
  hint?: string;
  badge?: ReactNode;
  className?: string;
  placeholder?: string;
  inputMode?: "text" | "numeric" | "email" | "tel" | "decimal";
  maxLength?: number;
  testId?: string;
}) {
  return (
    <Field label={label} error={error} hint={hint} badge={badge} className={className}>
      <Input
        value={value}
        data-testid={testId}
        onChange={(event) => onChange(mask ? mask(event.target.value) : event.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
      />
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
  badge,
}: {
  label: string;
  value: T | "";
  onChange: (value: T | "") => void;
  options: Array<{ value: T; label: string }>;
  className?: string;
  badge?: ReactNode;
}) {
  return (
    <Field label={label} className={className} badge={badge}>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as T | "")}
        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
      >
        <option value="">Selecione</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Valor em reais guardado como número (reais). Vazio = 0. */
export function MoneyField({
  label,
  value,
  onChange,
  className,
  hint,
}: {
  label: string;
  value: number | null;
  onChange: (value: number) => void;
  className?: string;
  hint?: string;
}) {
  const cents = value ? Math.round(value * 100) : 0;
  return (
    <Field label={label} className={className} hint={hint}>
      <CurrencyInput
        value={cents ? formatCentsBR(cents) : ""}
        onChange={(text) => onChange((parseMoneyToCents(text) ?? 0) / 100)}
      />
    </Field>
  );
}

export function PercentField({
  label,
  value,
  onChange,
  className,
  error,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  className?: string;
  error?: string | null;
}) {
  const text = value == null ? "" : value.toFixed(2).replace(".", ",");
  return (
    <Field label={label} className={className} error={error}>
      <PercentInput
        value={text}
        onChange={(next) => onChange(next ? Number(next.replace(",", ".")) : null)}
      />
    </Field>
  );
}

export function AddressFields({
  value,
  onChange,
  badge,
}: {
  value: Address;
  onChange: (next: Address) => void;
  badge?: ReactNode;
}) {
  const set = (patch: Partial<Address>) => onChange({ ...value, ...patch });
  return (
    <div className="grid gap-3 sm:grid-cols-6">
      <TextField
        className="sm:col-span-4"
        label="Rua / logradouro"
        value={value.street}
        onChange={(street) => set({ street })}
        badge={badge}
      />
      <TextField
        className="sm:col-span-2"
        label="Número"
        value={value.number}
        onChange={(number) => set({ number })}
        maxLength={20}
      />
      <TextField
        className="sm:col-span-3"
        label="Complemento"
        value={value.complement}
        onChange={(complement) => set({ complement })}
      />
      <TextField
        className="sm:col-span-3"
        label="Bairro"
        value={value.district}
        onChange={(district) => set({ district })}
      />
      <TextField
        className="sm:col-span-3"
        label="Cidade"
        value={value.city}
        onChange={(city) => set({ city })}
      />
      <TextField
        className="sm:col-span-1"
        label="UF"
        value={value.state}
        onChange={(state) => set({ state: state.toUpperCase() })}
        maxLength={2}
      />
      <TextField
        className="sm:col-span-2"
        label="CEP"
        value={value.zip}
        onChange={(zip) => set({ zip })}
        mask={maskCEP}
        inputMode="numeric"
      />
    </div>
  );
}

/** Data guardada como AAAA-MM-DD (o seletor nativo é o melhor no celular). */
export function DateField({
  label,
  value,
  onChange,
  className,
  badge,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  badge?: ReactNode;
  error?: string | null;
}) {
  return (
    <Field label={label} className={className} badge={badge} error={error}>
      <Input
        type="date"
        value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""}
        onChange={(event) => onChange(event.target.value)}
        max="9999-12-31"
      />
    </Field>
  );
}
