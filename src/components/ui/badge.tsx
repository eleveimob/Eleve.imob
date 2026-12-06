import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold tracking-[0.02em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f3a68] focus-visible:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-[#272727] bg-[#272727] text-white hover:bg-[#3a3a3a]",
        secondary:
          "border-[#e8e8e5] bg-[#f5f5f4] text-[#404040] hover:bg-[#ebebe9]",
        destructive:
          "border-transparent bg-[#a93b20] text-white hover:bg-[#8f311a]",
        outline: "border-[#e2e2df] bg-card text-[#414141]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
