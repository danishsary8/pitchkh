"use client";

import { useTranslations } from "next-intl";
import { openState } from "@/lib/booking-rules";
import type { Branch } from "@/lib/branches";
import { useIsClient } from "@/lib/hooks";

/**
 * Live glass pill in the hero ("3 open now"). Client-only so the Phnom Penh
 * clock matches the visitor's session and never triggers hydration mismatches.
 */
export function HeroOpenPill({ branches }: { branches: readonly Pick<Branch, "open" | "close">[] }) {
  const t = useTranslations("book.home");
  const isClient = useIsClient();
  if (!isClient) return null;
  const openCount = branches.filter((b) => openState(b).open).length;
  if (openCount === 0) return null;

  return (
    <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-black/35 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
      <span aria-hidden className="size-2 rounded-full bg-[#3ddc84] shadow-[0_0_8px_#3ddc84]" />
      {t("openNow", { count: openCount })}
    </span>
  );
}
