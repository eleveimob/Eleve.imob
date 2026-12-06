import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[11px] text-[13px] font-semibold tracking-[-0.01em] transition-[background-color,color,border-color,box-shadow,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f3a68]/70 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100 [&_svg]:pointer-events-none [&_svg]:size-[16px] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border border-[#0b1a33] bg-[#0b1a33] text-white shadow-[0_7px_18px_-13px_rgba(0,0,0,.8)] hover:border-[#333] hover:bg-[#323232] hover:shadow-[0_12px_25px_-17px_rgba(0,0,0,.55)]",
        destructive: "border border-red-600 bg-red-600 text-white hover:bg-red-700",
        outline: "border border-[#dededb] bg-card text-[#202020] hover:border-[#bdbdb8] hover:bg-[#f8f8f7] hover:shadow-[0_6px_16px_-13px_rgba(0,0,0,.45)]",
        secondary: "border border-[#e8e8e5] bg-[#f3f3f1] text-[#252525] hover:border-[#d5d5d1] hover:bg-[#eaeae8]",
        ghost: "border border-transparent bg-transparent text-current hover:bg-[#1f3a68]/[0.09]",
        link: "rounded-none text-[#c4580b] underline-offset-4 hover:underline hover:text-[#9b4507]",
        premium: "border border-[#1f3a68] bg-[#1f3a68] text-white shadow-[0_8px_18px_-14px_rgba(31,58,104,.75)] hover:bg-[#d85f08]",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-[10px] px-3.5 text-xs",
        lg: "h-11 rounded-xl px-6",
        icon: "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
