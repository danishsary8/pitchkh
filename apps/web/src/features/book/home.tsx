import { getLocale, getTranslations } from "next-intl/server";
import Image from "next/image";
import { KramaStrip } from "@/components/brand/pitch-art";
import { SiteFooter } from "@/components/layout/site-footer";
import { liveBranchList } from "@/server/branches";
import { BranchGrid } from "./branch-grid";

/**
 * Home: a compact floodlit pitch hero at dusk (so the sport filters and first
 * branch card sit above the fold, including inside Telegram's Mini App window),
 * followed by the interactive branch list.
 */
export async function HomePage() {
  const t = await getTranslations();
  const locale = await getLocale();
  const branches = await liveBranchList();
  return (
    <>
      <section aria-labelledby="home-title" className="relative isolate overflow-hidden bg-[#0c1f1a] text-white">
        <Image src="/assets/brand/hero.webp" alt="" fill priority sizes="100vw" className="-z-10 object-cover object-[50%_58%] opacity-90" />
        {/* Rich turf-green dusk scrim: high contrast for white type while keeping the pitch glow visible. */}
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgb(6_20_15/0.46)_0%,rgb(6_20_15/0.24)_42%,rgb(5_18_13/0.9)_100%)]" />
        <div className="mx-auto flex min-h-[14.5rem] w-full max-w-6xl flex-col justify-end gap-2.5 px-4 pt-8 pb-4 sm:min-h-[21rem] sm:gap-4 sm:pt-12 sm:pb-6 lg:min-h-[24rem] lg:px-6 lg:pb-8">
          <h1 id="home-title" className="font-display max-w-2xl text-[clamp(1.9rem,7.8vw,4.75rem)] leading-[0.98] text-balance drop-shadow-[0_2px_20px_rgb(0_0_0/0.35)]">
            {t("book.home.title")}
          </h1>
          <p className="max-w-xl text-sm text-pretty text-white/88 sm:text-lg">{t("book.home.subtitle")}</p>
          {/* Compact inline trust strip: one clean row of pills instead of tall cards. */}
          <ol className="flex flex-wrap gap-1.5 text-[0.75rem] leading-tight sm:gap-2 sm:text-[0.875rem]">
            {(["one", "two", "three"] as const).map((step, i) => (
              <li key={step} className="inline-flex items-center gap-1.5 rounded-full bg-white/14 py-1 pr-2.5 pl-1 backdrop-blur-md sm:gap-2 sm:py-1.5 sm:pr-3.5 sm:pl-1.5">
                <span className="font-num grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[0.7rem] font-bold text-accent-foreground sm:size-6 sm:text-xs">{i + 1}</span>
                <span>{t(`book.home.step.${step}`)}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <KramaStrip className="h-2" />

      <BranchGrid branches={branches} locale={locale} />
      <SiteFooter />
    </>
  );
}
