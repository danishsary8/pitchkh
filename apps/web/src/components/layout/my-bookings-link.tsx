"use client";

import { Ticket } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link } from "@/components/common/link";
import { Button } from "@/components/ui/button";
import { telegramInitData } from "@/lib/telegram-webapp";

/** Header shortcut to My bookings. Only inside Telegram, where we know who the customer is. */
export function MyBookingsLink() {
  const t = useTranslations("my");
  const [show, setShow] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Telegram is only known after hydration
  useEffect(() => setShow(!!telegramInitData()), []);
  if (!show) return null;
  return (
    <Button variant="ghost" size="icon-sm" asChild>
      <Link href="/my" aria-label={t("title")} title={t("title")}>
        <Ticket />
      </Link>
    </Button>
  );
}
