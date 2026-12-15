/**
 * Telegram deep links. No bot and no backend: links open the Telegram app
 * (or web.telegram.org) and the person sends the message themselves.
 */

const KH_CODE = "855";

/**
 * A phone number as international digits (without "+"), defaulting local
 * Cambodian numbers to 855, e.g. "012 345 678" -> "85512345678",
 * "+855 (0)12 345 678" -> "85512345678", "+66 81 234 5678" -> "66812345678".
 * Null when it is too short to be a number.
 */
export function toKhInternational(phone: string): string | null {
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
    if (digits.startsWith(KH_CODE + "0")) digits = KH_CODE + digits.slice(KH_CODE.length + 1);
    return digits.length >= 10 && digits.length <= 15 ? digits : null;
  }
  if (hasPlus) {
    if (digits.startsWith(KH_CODE + "0")) digits = KH_CODE + digits.slice(KH_CODE.length + 1);
    if (digits.startsWith(KH_CODE)) return digits.length >= KH_CODE.length + 8 ? digits : null;
    // Preserve explicit non-Cambodian international numbers (e.g. +66..., +1...).
    return digits.length >= 8 && digits.length <= 15 ? digits : null;
  }
  if (digits.startsWith("0")) digits = KH_CODE + digits.slice(1);
  else if (digits.startsWith(KH_CODE + "0")) digits = KH_CODE + digits.slice(KH_CODE.length + 1);
  else if (!digits.startsWith(KH_CODE)) digits = KH_CODE + digits;
  // 855 + 8 or 9 digit subscriber number.
  return digits.length >= KH_CODE.length + 8 ? digits : null;
}

/** Opens a Telegram chat with whoever owns this phone number. */
export function telegramChatUrl(phone: string): string | null {
  const number = toKhInternational(phone);
  return number ? `https://t.me/+${number}` : null;
}

/** Telegram's share screen: pick a chat or group, the link and message are filled in. */
export function telegramShareUrl(url: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}

/** Site language for a Telegram user's app language (Telegram sends e.g. "km" or "en-GB"). */
export function telegramLocale(languageCode: string | undefined): "km" | "en" {
  return languageCode?.toLowerCase().startsWith("km") ? "km" : "en";
}
