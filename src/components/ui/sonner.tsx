import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from "lucide-react";
import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Avisos rápidos (toasts): cartão do tema com faixa e ícone na cor do tipo (sucesso, erro, atenção, informação).
 * Só tokens do tema, então funciona igual no claro e no escuro. Sem `richColors`: a cor vem daqui, não da biblioteca.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      closeButton
      icons={{
        success: <CheckCircle2 className="size-5 text-success" aria-hidden="true" />,
        error: <XCircle className="size-5 text-destructive" aria-hidden="true" />,
        warning: <AlertTriangle className="size-5 text-warning" aria-hidden="true" />,
        info: <Info className="size-5 text-accent" aria-hidden="true" />,
        loading: <Loader2 className="size-5 text-muted-foreground motion-safe:animate-spin" aria-hidden="true" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "group toast relative overflow-hidden group-[.toaster]:rounded-2xl group-[.toaster]:border group-[.toaster]:border-border group-[.toaster]:bg-popover group-[.toaster]:py-3.5 group-[.toaster]:pl-5 group-[.toaster]:pr-4 group-[.toaster]:text-popover-foreground group-[.toaster]:shadow-xl before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-border before:content-[''] motion-reduce:!transition-none",
          title: "group-[.toast]:text-sm group-[.toast]:font-bold group-[.toast]:leading-snug group-[.toast]:text-foreground",
          description: "group-[.toast]:text-[13px] group-[.toast]:leading-snug group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:min-h-9 group-[.toast]:rounded-lg group-[.toast]:bg-primary group-[.toast]:px-3 group-[.toast]:font-semibold group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:min-h-9 group-[.toast]:rounded-lg group-[.toast]:bg-muted group-[.toast]:px-3 group-[.toast]:text-muted-foreground",
          closeButton: "group-[.toast]:border-border group-[.toast]:bg-popover group-[.toast]:text-muted-foreground group-[.toast]:hover:bg-secondary",
          success: "before:!bg-success",
          error: "before:!bg-destructive",
          warning: "before:!bg-warning",
          info: "before:!bg-accent",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
