"use client";

import * as React from "react";
import { CalendarDays } from "lucide-react";
import { ptBR } from "date-fns/locale";

import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  brazilianDateToISO,
  calendarDateToISO,
  isoToBrazilianDate,
  maskBrazilianDate,
  parseISOCalendarDate,
} from "@/lib/dateBRInput";
import { cn } from "@/lib/utils";

export type DateInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange" | "min" | "max"> & {
  /** Datas internas sempre em AAAA-MM-DD. */
  value: string;
  /** Emite AAAA-MM-DD, mesmo quando a pessoa digita dd/mm/aaaa. */
  onValueChange: (isoDate: string) => void;
  min?: string;
  max?: string;
};

export function DateInput({
  value = "",
  onValueChange,
  min,
  max,
  id,
  name,
  required,
  disabled,
  className,
  placeholder = "dd/mm/aaaa",
  onBlur,
  ...props
}: DateInputProps) {
  const [draft, setDraft] = React.useState(() => isoToBrazilianDate(value));
  const [isOpen, setIsOpen] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);
  const lastEmittedValue = React.useRef<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const errorId = React.useId();

  React.useEffect(() => {
    if (value !== lastEmittedValue.current) {
      setDraft(isoToBrazilianDate(value));
      setInvalid(false);
    }
    lastEmittedValue.current = null;
  }, [value]);

  const minDate = parseISOCalendarDate(min);
  const maxDate = parseISOCalendarDate(max);
  const selected = parseISOCalendarDate(value);
  const isAllowed = (date: Date) =>
    (!minDate || date >= minDate) && (!maxDate || date <= maxDate);

  function emit(iso: string) {
    if (iso !== value) {
      lastEmittedValue.current = iso;
      onValueChange(iso);
    }
  }

  function handleTyping(event: React.ChangeEvent<HTMLInputElement>) {
    const next = maskBrazilianDate(event.target.value);
    setDraft(next);
    setInvalid(false);
    inputRef.current?.setCustomValidity("");
    const iso = brazilianDateToISO(next);
    if (iso && isAllowed(parseISOCalendarDate(iso)!)) {
      emit(iso);
    } else if (value) {
      // Não mantém uma data antiga caso o usuário esteja alterando a data.
      emit("");
    }
  }

  function handleBlur(event: React.FocusEvent<HTMLInputElement>) {
    const iso = brazilianDateToISO(draft);
    const hasError = Boolean(draft) && (!iso || !isAllowed(parseISOCalendarDate(iso)!));
    setInvalid(hasError);
    inputRef.current?.setCustomValidity(hasError ? "Informe uma data válida no formato dd/mm/aaaa." : "");
    onBlur?.(event);
  }

  function pickDate(date: Date | undefined) {
    if (!date || !isAllowed(date)) return;
    const iso = calendarDateToISO(date);
    setDraft(isoToBrazilianDate(iso));
    setInvalid(false);
    inputRef.current?.setCustomValidity("");
    emit(iso);
    setIsOpen(false);
  }

  return (
    <div className={cn("relative w-full min-w-0", className)} lang="pt-BR">
      <Input
        {...props}
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        placeholder={placeholder}
        value={draft}
        disabled={disabled}
        required={required}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : props["aria-describedby"]}
        onChange={handleTyping}
        onBlur={handleBlur}
        className="h-full min-h-10 w-full pr-11 font-medium tabular-nums"
      />
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label="Escolher data no calendário"
            title="Selecionar data"
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-[11px] text-[#686868] transition-colors hover:bg-[#fff3ea] hover:text-[#be5106] focus-visible:outline-2 focus-visible:outline-[#1f3a68] disabled:pointer-events-none disabled:opacity-40"
          >
            <CalendarDays className="size-[17px]" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={8} className="w-[min(360px,calc(100vw-2rem))] border-[#e8e8e6] bg-card p-2 shadow-[0_22px_65px_-28px_rgba(0,0,0,.3)]">
          <Calendar
            mode="single"
            locale={ptBR}
            selected={selected}
            onSelect={pickDate}
            disabled={(date) => !isAllowed(date)}
            defaultMonth={selected ?? maxDate ?? minDate ?? new Date()}
            captionLayout="dropdown"
            startMonth={new Date(1900, 0, 1)}
            endMonth={new Date(2100, 11, 1)}
            className="eleve-date-calendar !p-2"
          />
        </PopoverContent>
      </Popover>
      {invalid ? <span id={errorId} className="mt-1 block text-xs text-red-700">Data inválida. Use dia/mês/ano.</span> : null}
    </div>
  );
}
