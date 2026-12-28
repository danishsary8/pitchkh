"use client";

import { formatUsd, type Sport } from "@pitchkh/shared";
import { Clock, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { useState } from "react";
import { SportIcon } from "@/components/brand/pitch-art";
import { Link } from "@/components/common/link";
import { branchName, branchSports, type Branch } from "@/lib/branches";
import { cn } from "@/lib/utils";
import { OpenBadge } from "./open-badge";

const SPORTS: readonly Sport[] = ["football", "volleyball", "tennis"];

/**
 * Sport filter pills + branch cards. Keeps the first branch card visible above
 * the fold on phones and inside Telegram's compact Mini App window.
 */
export function BranchGrid({ branches, locale }: { branches: readonly Branch[]; locale: string }) {
  const t = useTranslations();
  const [sport, setSport] = useState<Sport | "all">("all");

  const visible = sport === "all" ? branches : branches.filter((b) => branchSports(b).includes(sport));

  return (
    <section aria-labelledby="branches-title" className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 pt-4 lg:gap-5 lg:px-6 lg:pt-8">
      <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5 lg:mx-0 lg:px-0" role="group" aria-label={t("book.branch.sport")}>
        <button
          type="button"
          onClick={() => setSport("all")}
          aria-pressed={sport === "all"}
          className={cn(
            "press inline-flex min-h-10 shrink-0 items-center rounded-full px-4 text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring",
            sport === "all" ? "bg-primary text-primary-foreground shadow-sm" : "border border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {t("common.all")}
        </button>
        {SPORTS.map((s) => {
          const active = sport === s;
          return (
            <button
              key={s}
              type="button"
              onClick={() => setSport(s)}
              aria-pressed={active}
              className={cn(
                "press inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring",
                active ? "bg-primary text-primary-foreground shadow-sm" : "border border-border bg-card text-foreground hover:bg-secondary",
              )}
            >
              <SportIcon sport={s} className="size-4" />
              {t(`sport.${s}`)}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3">
        <h2 id="branches-title" className="text-xl font-bold tracking-tight sm:text-2xl">
          {t("book.home.branches")}
        </h2>
        <span className="font-num rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">{visible.length}</span>
      </div>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
        {visible.map((branch, index) => {
          const open = branch.fields.filter((f) => f.status === "active");
          const from = Math.min(...(open.length ? open : branch.fields).map((f) => f.pricePerHourUsd));
          return (
            <li key={branch.slug}>
              <Link
                href={`/branch/${branch.slug}`}
                className="press group flex h-full flex-col overflow-hidden rounded-[1.25rem] bg-card shadow-[0_1px_0_var(--border)] outline-none focus-visible:ring-3 focus-visible:ring-ring"
              >
                <div className="relative aspect-[16/10] overflow-hidden bg-[#0c1f1a] sm:aspect-[4/3]">
                  {branch.photos[0] ? (
                    <Image
                      src={branch.photos[0]}
                      alt=""
                      fill
                      sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                      className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04] motion-reduce:transition-none"
                      priority={index === 0}
                    />
                  ) : null}
                  <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,transparent_38%,rgb(7_18_14/0.86)_100%)]" />
                  <OpenBadge branch={branch} className="absolute top-3 left-3" />
                  <h3 className="font-display absolute inset-x-4 bottom-3.5 text-[1.55rem] text-white sm:bottom-4 sm:text-[1.7rem]">{branchName(branch, locale)}</h3>
                </div>
                <div className="flex flex-1 flex-col gap-2.5 p-3.5 sm:gap-3 sm:p-4">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                    <p className="flex items-center gap-1.5">
                      <MapPin className="size-4 shrink-0" aria-hidden />
                      {branch.district}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Clock className="size-4 shrink-0" aria-hidden />
                      <span className="font-num">{branch.open}–{branch.close}</span>
                    </p>
                  </div>
                  <div className="mt-auto flex items-center gap-2.5 border-t border-border pt-2.5 sm:gap-3 sm:pt-3">
                    <ul className="flex gap-1.5" aria-label={t("book.branch.sport")}>
                      {branchSports(branch).map((s) => (
                        <li key={s} title={t(`sport.${s}`)} className="grid size-8 place-items-center rounded-full bg-secondary" style={{ color: `var(--sport-${s})` }}>
                          <SportIcon sport={s} className="size-4.5" />
                          <span className="sr-only">{t(`sport.${s}`)}</span>
                        </li>
                      ))}
                    </ul>
                    <span className="ml-auto text-sm text-muted-foreground">{t("book.home.from", { price: formatUsd(from) })}</span>
                    <span className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors group-hover:bg-primary/90">
                      {t("book.home.book")}
                    </span>
                  </div>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
