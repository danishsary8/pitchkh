"use client";

import { Loader2 } from "lucide-react";
import { Switch as SwitchPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Spinner({ className, label, ...props }: ComponentProps<"svg"> & { label?: string }) {
  return (
    <Loader2
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  );
}

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn("peer inline-flex h-7 w-12 shrink-0 items-center rounded-full bg-input transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50 data-[state=checked]:bg-primary", className)}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-5.5 translate-x-0.75 rounded-full bg-white transition-transform duration-150 ease-out data-[state=checked]:translate-x-5.75" />
    </SwitchPrimitive.Root>
  );
}
