import type { Metadata } from "next";
import { MyBookings } from "@/features/book/my-bookings";
import { usePageLocale, type LocalePageProps } from "@/i18n/page";

export const metadata: Metadata = { title: "My bookings", robots: { index: false } };

export default function Page({ params }: LocalePageProps) {
  usePageLocale(params);
  return <MyBookings />;
}
