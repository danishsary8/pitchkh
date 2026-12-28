import { getLocale, getTranslations } from "next-intl/server";
import Image from "next/image";
import { KramaStrip } from "@/components/brand/pitch-art";
import { SiteFooter } from "@/components/layout/site-footer";
import { liveBranchList } from "@/server/branches";
import { BranchGrid } from "./branch-grid";
import { HeroOpenPill } from "./hero-open-pill";
import { HeroQuickBook } from "./hero-quick-book";

/**
 * Home: a compact, app-first dusk hero (live open count, punchy 2-word title,
 * glass quick-book bar) above the thin Krama divider, sport filter pills and
 * the first branch card visible above the fold.
 */
export async function HomePage() {
  const t = await getTranslations();
  const locale = await getLocale();
  const branches = await liveBranchList();
  const primary = branches[0];

  return (
    <>
      <section aria-labelledby="home-title" className="relative isolate overflow-hidden bg-[#0c1f1a] text-white">
        <Image src="/assets/brand/hero-night.webp" alt="" fill priority sizes="100vw" className="-z-10 object-cover object-[50%_52%] opacity-90" />
        {/* Emerald-left scrim keeps display type crisp while letting dusk floodlights glow on the right. */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[linear-gradient(100deg,rgb(6_36_23/0.9)_0%,rgb(6_36_23/0.58)_52%,rgb(6_20_15/0.28)_100%),linear-gradient(180deg,rgb(6_20_15/0.28)_0%,transparent_45%,rgb(5_18_13/0.78)_100%)]"
        />
        <div className="mx-auto flex min-h-[14.25rem] w-full max-w-6xl flex-col justify-between gap-6 px-4 pt-4 pb-4 sm:min-h-[20rem] sm:pt-6 sm:pb-7 lg:min-h-[22.5rem] lg:px-6 lg:pb-9">
          <div className="min-h-6">
            <HeroOpenPill branches={branches} />
          </div>
          <div className="flex flex-col gap-2 sm:gap-3">
            <h1 id="home-title" className="font-display max-w-2xl text-[clamp(2rem,8.5vw,4.75rem)] leading-[0.98] text-balance drop-shadow-[0_2px_18px_rgb(0_0_0/0.35)]">
              {t("book.home.heroTitle")}
            </h1>
            <p className="text-sm font-medium text-white/88 sm:text-lg">{t("book.home.heroSubtitle")}</p>
            {primary ? <HeroQuickBook targetSlug={primary.slug} open={primary.open} close={primary.close} /> : null}
          </div>
        </div>
      </section>
      <KramaStrip className="h-1.5" />

      <BranchGrid branches={branches} locale={locale} />
      <SiteFooter />
    </>
  );
}
