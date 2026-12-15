"use client";

import { telegramLocale } from "@pitchkh/shared";
import { useLocale } from "next-intl";
import { useTheme } from "next-themes";
import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { parentOf } from "@/lib/back-navigation";
import { getMiniApp, markTelegramReady } from "@/lib/telegram-webapp";

const LOCALE_PICKED = "pitchkh-tg-locale";
// Header and background colours per theme, matching --background in globals.css.
const COLORS = { light: "#f2f5ef", dark: "#07120e" } as const;

/**
 * Makes the site behave like a Telegram Mini App when it is opened from the
 * PitchKH bot: full height, Telegram's theme and language, and Telegram's own
 * back button. Renders nothing; outside Telegram it only loads the small script.
 */
export function TelegramMiniApp() {
  const [loaded, setLoaded] = useState(false);
  const { resolvedTheme } = useTheme();
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();

  // Telegram's header and background follow the app's own theme (light unless the
  // customer switches), not Telegram's, so the brand looks the same for everyone.
  useEffect(() => {
    const app = getMiniApp();
    if (!loaded || !app) return;
    const scheme = resolvedTheme === "dark" ? "dark" : "light";
    app.setHeaderColor(COLORS[scheme]);
    app.setBackgroundColor(COLORS[scheme]);
  }, [loaded, resolvedTheme]);

  // Start-up: ready, full height, and the user's language on first open.
  useEffect(() => {
    const app = getMiniApp();
    if (!loaded || !app) return;
    document.documentElement.dataset.telegram = "true";
    app.ready();
    app.expand();

    try {
      if (!localStorage.getItem(LOCALE_PICKED)) {
        localStorage.setItem(LOCALE_PICKED, "1");
        const wanted = telegramLocale(app.initDataUnsafe.user?.language_code);
        if (wanted !== locale) router.replace(`${pathname}${window.location.search}`, { locale: wanted });
      }
    } catch {
      // Storage blocked: keep the current language.
    }
    // Runs once when the script is ready; language and path are read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // Track whether the user has navigated inside the app so Telegram's BackButton
  // falls back to parentOf(pathname) on deep-linked pages instead of doing nothing.
  const firstPath = useRef<string | null>(null);
  const movedInside = useRef(false);
  useEffect(() => {
    if (firstPath.current === null) firstPath.current = pathname;
    else if (pathname !== firstPath.current) movedInside.current = true;
  }, [pathname]);

  // Telegram's back button on every page but the home page.
  const back = useCallback(() => {
    const parent = parentOf(pathname);
    if (movedInside.current && window.history.length > 1) router.back();
    else if (parent) router.push(parent);
    else router.back();
  }, [pathname, router]);
  useEffect(() => {
    const app = getMiniApp();
    if (!loaded || !app) return;
    if (pathname === "/") app.BackButton.hide();
    else app.BackButton.show();
    app.BackButton.onClick(back);
    return () => app.BackButton.offClick(back);
  }, [loaded, pathname, back]);

  const onSettled = () => {
    setLoaded(true);
    markTelegramReady();
  };

  return <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={onSettled} onError={onSettled} />;
}
