"use client";

import { Ticket } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { Link } from "@/components/common/link";
import { Button } from "@/components/ui/button";
import { subscribeTelegramReady, telegramInitData } from "@/lib/telegram-webapp";

const hasInitData = () => !!telegramInitData();
const serverFalse = () => false;

/** Header shortcut to My bookings. Only inside Telegram, where we know who the customer is. */
export function MyBookingsLink() {
  const t = useTranslations("my");
  const show = useSyncExternalStore(subscribeTelegramReady, hasInitData, serverFalse);
  if (!show) return null;
  return (
    <Button variant="ghost" size="icon-sm" asChild>
      <Link href="/my" aria-label={t("title")} title={t("title")}>
        <Ticket />
      </Link>
    </Button>
  );
}
