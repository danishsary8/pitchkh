"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { CustomerHistory } from "@/lib/booking-rules";

/** "New customer", "5 visits" or "5 visits · 2 no-shows", so staff know who they're confirming. */
export function HistoryBadge({ history }: { history: CustomerHistory | undefined }) {
  const t = useTranslations("staff.history");
  if (!history || history.visits + history.noShows === 0) return <Badge variant="outline">{t("new")}</Badge>;
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant="success" className="font-num">{t("visits", { count: history.visits })}</Badge>
      {history.noShows ? <Badge variant="destructive" className="font-num">{t("noShows", { count: history.noShows })}</Badge> : null}
    </span>
  );
}
