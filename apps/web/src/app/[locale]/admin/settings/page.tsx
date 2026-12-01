import type { Metadata } from "next";
import { SettingsPage } from "@/features/staff/settings-page";
import { usePageLocale, type LocalePageProps } from "@/i18n/page";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };

export default function Page({ params }: LocalePageProps) {
  usePageLocale(params);
  return <SettingsPage />;
}
