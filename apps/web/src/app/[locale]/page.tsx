import type { Metadata } from "next";
import { HomePage } from "@/features/book/home";
import { usePageLocale, type LocalePageProps } from "@/i18n/page";

export const metadata: Metadata = {
  alternates: { languages: { en: "/en", km: "/km" } },
};

/** Re-read the owner's settings at most once a minute; a save refreshes it at once. */
export const revalidate = 60;

export default function Page({ params }: LocalePageProps) {
  usePageLocale(params);
  return <HomePage />;
}
