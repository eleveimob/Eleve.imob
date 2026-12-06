import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MONTHS, monthLabel } from "@/lib/format";

export type Period = { month: number; year: number };

export function shiftPeriod(p: Period, delta: number): Period {
  const idx = p.year * 12 + (p.month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

export function MonthNav({
  value,
  onChange,
  compact = false,
}: {
  value: Period;
  onChange: (p: Period) => void;
  compact?: boolean;
}) {
  const years = Array.from({ length: 9 }, (_, i) => new Date().getFullYear() - 4 + i);

  return (
    <div className="flex items-center gap-1.5">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Mês anterior"
        className="size-9 rounded-full text-muted-foreground hover:text-foreground"
        onClick={() => onChange(shiftPeriod(value, -1))}
      >
        <ChevronLeft className="size-4" />
      </Button>

      {compact ? (
        <span className="min-w-[9.5rem] text-center text-sm font-medium">{monthLabel(value.month, value.year)}</span>
      ) : (
        <div className="flex items-center gap-1.5">
          <Select value={String(value.month)} onValueChange={(v) => onChange({ ...value, month: Number(v) })}>
            <SelectTrigger aria-label="Mês" className="h-9 w-[8.5rem] border-border bg-card text-sm font-medium">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MONTHS.map((m, i) => (
                <SelectItem key={m} value={String(i + 1)}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={String(value.year)} onValueChange={(v) => onChange({ ...value, year: Number(v) })}>
            <SelectTrigger aria-label="Ano" className="h-9 w-[5.5rem] border-border bg-card text-sm font-medium">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <Button
        variant="ghost"
        size="icon"
        aria-label="Próximo mês"
        className="size-9 rounded-full text-muted-foreground hover:text-foreground"
        onClick={() => onChange(shiftPeriod(value, 1))}
      >
        <ChevronRight className="size-4" />
      </Button>
    </div>
  );
}
