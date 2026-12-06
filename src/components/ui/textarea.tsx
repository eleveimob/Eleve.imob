import * as React from "react";

import { cn } from "@/lib/utils";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "flex min-h-[88px] w-full resize-y rounded-[11px] border border-[#e0e0dd] bg-card px-3.5 py-3 text-[13px] leading-relaxed text-[#202020] shadow-[0_1px_2px_rgba(0,0,0,.018)] outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-[#a0a09c] hover:border-[#c9c9c5] focus-visible:border-[#1f3a68] focus-visible:ring-[3px] focus-visible:ring-[#1f3a68]/[0.12] disabled:cursor-not-allowed disabled:bg-[#f6f6f5] disabled:opacity-60 md:text-[13px]",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
