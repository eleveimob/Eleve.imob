import * as React from "react";
import { Check, Loader2 } from "lucide-react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * Blocos de layout compartilhados pelos formulários (modais e páginas): rótulo sempre acima do campo,
 * seções com título, grade que vira 1 coluna no celular e rodapé fixo com as ações.
 * Só apresentação: nenhuma regra de negócio mora aqui.
 */

export type FormDialogSize = "sm" | "md" | "lg" | "xl";
const DIALOG_WIDTH: Record<FormDialogSize, string> = {
  sm: "sm:max-w-md",
  md: "sm:max-w-[40rem]",
  lg: "sm:max-w-[48rem]",
  xl: "sm:max-w-[60rem]",
};

/** Casca de modal de formulário: cabeçalho e rodapé fixos, só o miolo rola. Use com FormDialogHeader, FormBody e FormFooter dentro de um <form className={formShellClass}>. */
export const FormDialogContent = React.forwardRef<React.ElementRef<typeof DialogContent>, React.ComponentPropsWithoutRef<typeof DialogContent> & { size?: FormDialogSize }>(
  ({ className, size = "md", ...props }, ref) => (
    <DialogContent
      ref={ref}
      onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement | null)?.focus(); }}
      className={cn("flex max-h-[92dvh] outline-none focus:outline-none focus-visible:outline-none w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:w-full", DIALOG_WIDTH[size], className)}
      {...props}
    />
  ),
);
FormDialogContent.displayName = "FormDialogContent";

/** Aparência de <select> nativo, igual à do Input (use onde o select nativo já é usado, p. ex. em listas com optgroup). */
export const nativeSelectClass = "h-10 w-full min-w-0 rounded-[11px] border border-input bg-card px-3 text-[13px] text-foreground outline-none transition-[border-color,box-shadow] hover:border-muted-foreground/40 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/15 disabled:cursor-not-allowed disabled:opacity-60";

/** Classe do <form> dentro de FormDialogContent: ocupa a altura restante e deixa o corpo rolar. */
export const formShellClass = "flex min-h-0 flex-1 flex-col";

export function FormDialogHeader({ title, description, eyebrow, className }: { title: React.ReactNode; description?: React.ReactNode; eyebrow?: React.ReactNode; className?: string }) {
  return (
    <DialogHeader className={cn("space-y-1 border-b border-border px-5 py-4 pr-14 text-left sm:px-6", className)}>
      {eyebrow ? <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-accent">{eyebrow}</p> : null}
      <DialogTitle className="text-lg">{title}</DialogTitle>
      {description ? <DialogDescription className="text-[13px] leading-relaxed">{description}</DialogDescription> : <DialogDescription className="sr-only">Formulário</DialogDescription>}
    </DialogHeader>
  );
}

/** Miolo rolável do formulário. */
export function FormBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6", className)} {...props} />;
}

/** Seção com título curto; separa grupos de campos sem criar caixas dentro de caixas. */
export function FormSection({ title, description, children, className }: { title?: React.ReactNode; description?: React.ReactNode; children: React.ReactNode; className?: string }) {
  const headingId = React.useId();
  return (
    <section aria-labelledby={title ? headingId : undefined} className={cn("space-y-4", className)}>
      {title ? (
        <div className="space-y-0.5 border-b border-border pb-2">
          <h3 id={headingId} className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{title}</h3>
          {description ? <p className="text-xs leading-relaxed text-muted-foreground">{description}</p> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Grade responsiva: 1 coluna no celular; `cols` colunas a partir de 640px (3 vira 2 até 1024px). */
export function FormGrid({ cols = 2, className, ...props }: React.HTMLAttributes<HTMLDivElement> & { cols?: 1 | 2 | 3 | 4 }) {
  const map = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" } as const;
  return <div className={cn("grid grid-cols-1 gap-x-4 gap-y-4", map[cols], className)} {...props} />;
}

/**
 * Erros inline por campo. `fail(campo, mensagem)` registra o erro, avisa por toast quando `notify` é passado
 * e devolve false, para encadear nas validações do envio: `if (!x) return fail("x", "Informe x.")`.
 */
export function useFieldErrors(onFail?: (message: string) => void) {
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const fail = React.useCallback((field: string, message: string) => {
    setErrors({ [field]: message });
    onFail?.(message);
    // Leva o foco ao campo com problema para quem usa teclado ou leitor de tela.
    if (typeof document !== "undefined") requestAnimationFrame(() => document.getElementById(field)?.focus());
    return false as const;
  }, [onFail]);
  const clear = React.useCallback((field?: string) => {
    setErrors((current) => {
      if (!field) return Object.keys(current).length ? {} : current;
      if (!(field in current)) return current;
      const { [field]: _removed, ...rest } = current;
      return rest;
    });
  }, []);
  return { errors, fail, clear };
}

/** Texto do erro/ajuda ligado ao campo por aria-describedby. */
export function fieldMessageId(id: string, kind: "erro" | "ajuda") {
  return `${id}-${kind}`;
}

/** Liga o erro/ajuda ao controle (aria-describedby/aria-invalid) quando o filho é um único elemento que ainda não definiu isso. */
function describe(children: React.ReactNode, id: string, hasError: boolean, hasHint: boolean) {
  if (!hasError && !hasHint) return children;
  if (!React.isValidElement(children) || children.type === React.Fragment) return children;
  const props = children.props as { "aria-describedby"?: string; "aria-invalid"?: boolean };
  if (props["aria-describedby"]) return children;
  return React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
    "aria-describedby": fieldMessageId(id, hasError ? "erro" : "ajuda"),
    ...(hasError && props["aria-invalid"] === undefined ? { "aria-invalid": true } : {}),
  });
}

/**
 * Campo com rótulo acima, marcação de obrigatório, ajuda e erro inline em português.
 * `htmlFor` precisa ser o id do controle; o controle deve usar `aria-describedby` com fieldMessageId quando houver erro/ajuda.
 */
export function FormField({
  label, htmlFor, required, optional, hint, error, span, className, children,
}: {
  label: React.ReactNode;
  htmlFor: string;
  required?: boolean;
  optional?: boolean;
  hint?: React.ReactNode;
  error?: string | null;
  /** `full` ocupa a linha inteira da grade. */
  span?: "full";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("min-w-0 space-y-1.5", span === "full" && "sm:col-span-full", className)}>
      <label htmlFor={htmlFor} className="flex items-baseline gap-1 text-xs font-semibold leading-tight text-foreground">
        <span>{label}</span>
        {required ? <><span aria-hidden="true" className="text-destructive">*</span><span className="sr-only">(obrigatório)</span></> : null}
        {optional && !required ? <span className="text-[11px] font-normal text-muted-foreground">(opcional)</span> : null}
      </label>
      {describe(children, htmlFor, Boolean(error), Boolean(hint))}
      {error ? <p id={fieldMessageId(htmlFor, "erro")} role="alert" className="text-xs font-medium text-destructive">{error}</p> : null}
      {hint && !error ? <p id={fieldMessageId(htmlFor, "ajuda")} className="text-xs leading-snug text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Rodapé fixo com as ações do formulário: status à esquerda, ações à direita; no celular os botões ocupam a largura. */
export function FormFooter({ status, children, className }: { status?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col-reverse gap-3 border-t border-border bg-card px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:px-6", className)}>
      <div aria-live="polite" className="min-h-5 text-xs text-muted-foreground">{status}</div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end [&>button]:min-h-11 sm:[&>button]:min-h-10">{children}</div>
    </div>
  );
}

/** Botão principal de envio com estado de carregando e de salvo. */
export function SubmitButton({ pending, saved, children, pendingLabel = "Salvando…", savedLabel = "Salvo", disabled, ...props }: ButtonProps & { pending?: boolean; saved?: boolean; pendingLabel?: string; savedLabel?: string }) {
  return (
    <Button type="submit" variant="premium" {...props} disabled={pending || disabled} aria-busy={pending || undefined}>
      {pending ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : saved ? <Check className="size-4" /> : null}
      {pending ? pendingLabel : saved ? savedLabel : children}
    </Button>
  );
}

/** Botão secundário (Cancelar/Voltar) com o mesmo tamanho do principal. */
export function CancelButton({ children = "Cancelar", ...props }: ButtonProps) {
  return <Button type="button" variant="outline" {...props}>{children}</Button>;
}
