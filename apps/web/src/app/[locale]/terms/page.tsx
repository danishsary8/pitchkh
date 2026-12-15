import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/features/content/content-pages";
import { usePageLocale, type LocalePageProps } from "@/i18n/page";
import { routing } from "@/i18n/routing";

export async function generateMetadata({ params }: LocalePageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: hasLocale(routing.locales, locale) ? locale : "en", namespace: "legal.terms" });
  return { title: t("title"), alternates: { languages: { en: "/en/terms", km: "/km/terms" } } };
}

export default function Page({ params }: LocalePageProps) {
  usePageLocale(params);
  return <LegalPage kind="terms" />;
}
