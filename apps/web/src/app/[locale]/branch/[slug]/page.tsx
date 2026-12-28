import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { BranchBooking } from "@/features/book/branch-booking";
import { routing } from "@/i18n/routing";
import { bookableDates, DURATIONS } from "@/lib/booking-rules";
import { BRANCHES, branchName, findBranch } from "@/lib/branches";

// Always render with fresh Phnom Penh dates so bookableDates() never mismatches SSR vs client hydration.
export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return BRANCHES.map((b) => ({ slug: b.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  const branch = findBranch(slug);
  return branch
    ? {
        title: branchName(branch, locale),
        description: `${branch.address}, ${branch.district}`,
        alternates: { languages: { en: `/en/branch/${slug}`, km: `/km/branch/${slug}` } },
      }
    : {};
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{ date?: string; duration?: string; start?: string }>;
}) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  if (!findBranch(slug)) notFound();
  const q = await searchParams;
  const dates = bookableDates();
  const initialDate = q.date && dates.includes(q.date) ? q.date : undefined;
  const parsedDuration = q.duration ? Number(q.duration) : NaN;
  const initialDuration = (DURATIONS as readonly number[]).includes(parsedDuration) ? parsedDuration : undefined;
  const parsedStart = q.start ? Number(q.start) : NaN;
  const initialStart = Number.isInteger(parsedStart) && parsedStart >= 0 && parsedStart < 24 * 60 ? parsedStart : undefined;
  return <BranchBooking slug={slug} initialDate={initialDate} initialDuration={initialDuration} initialStart={initialStart} />;
}
