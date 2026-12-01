"use client";

import { ChevronLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Link } from "./link";

export function Container({ className, children, size = "lg" }: { className?: string; children: ReactNode; size?: "sm" | "md" | "lg" }) {
  return <div className={cn("mx-auto w-full px-4 lg:px-6", size === "sm" ? "max-w-xl" : size === "md" ? "max-w-4xl" : "max-w-7xl", className)}>{children}</div>;
}

/** Page title block with an optional back link and action. */
export function PageHeader({ title, subtitle, back, action, className }: { title: string; subtitle?: string; back?: string; action?: ReactNode; className?: string }) {
  const t = useTranslations("common");
  return (
    <div className={cn("flex flex-col gap-3 pt-4 pb-5 lg:pt-8", className)}>
      {back ? (
        <Link href={back} className="-ml-2 inline-flex h-10 w-fit items-center gap-1 rounded-full px-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4.5" />
          {t("back")}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="font-display text-[1.75rem] text-balance sm:text-4xl">{title}</h1>
          {subtitle ? <p className="max-w-2xl text-pretty text-muted-foreground">{subtitle}</p> : null}
        </div>
        {action}
      </div>
    </div>
  );
}
