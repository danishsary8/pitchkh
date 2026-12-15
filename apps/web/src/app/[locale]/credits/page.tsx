import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { CreditsPage } from "@/features/content/content-pages";
import credits from "@/features/content/photo-credits.json";
import { usePageLocale, type LocalePageProps } from "@/i18n/page";
import { routing } from "@/i18n/routing";

export async function generateMetadata({ params }: LocalePageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: hasLocale(routing.locales, locale) ? locale : "en", namespace: "credits" });
  return { title: t("title"), description: t("subtitle"), alternates: { languages: { en: "/en/credits", km: "/km/credits" } } };
}

export default function Page({ params }: LocalePageProps) {
  usePageLocale(params);
  return <CreditsPage credits={credits} />;
}
