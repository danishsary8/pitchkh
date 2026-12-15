import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/features/content/content-pages";
import { usePageLocale, type LocalePageProps } from "@/i18n/page";
import { routing } from "@/i18n/routing";

export async function generateMetadata({ params }: LocalePageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: hasLocale(routing.locales, locale) ? locale : "en", namespace: "legal.privacy" });
  return { title: t("title"), alternates: { languages: { en: "/en/privacy", km: "/km/privacy" } } };
}

export default function Page({ params }: LocalePageProps) {
  usePageLocale(params);
  return <LegalPage kind="privacy" />;
}
