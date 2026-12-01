import type { Metadata } from "next";
import { ReportPage } from "@/features/staff/report-page";
import { usePageLocale, type LocalePageProps } from "@/i18n/page";

export const metadata: Metadata = { title: "Report", robots: { index: false } };

export default function Page({ params }: LocalePageProps) {
  usePageLocale(params);
  return <ReportPage />;
}
