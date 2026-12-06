import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <img
      src="/eleve-logo.png"
      alt="ELEVE Gestão Imobiliária"
      className={cn("h-8 w-auto select-none", className)}
    />
  );
}
