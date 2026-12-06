import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-[11px] border border-[#e0e0dd] bg-card px-3.5 py-2 text-[13px] text-[#202020] shadow-[0_1px_2px_rgba(0,0,0,.018)] outline-none transition-[border-color,box-shadow,background-color] duration-200 placeholder:text-[#a0a09c] hover:border-[#c9c9c5] focus-visible:border-[#1f3a68] focus-visible:ring-[3px] focus-visible:ring-[#1f3a68]/[0.12] disabled:cursor-not-allowed disabled:bg-[#f6f6f5] disabled:opacity-60 file:border-0 file:bg-transparent file:text-xs file:font-semibold file:text-foreground md:text-[13px]",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
