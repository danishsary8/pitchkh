const DEFAULT_SITE_URL = "https://pitchkh.vercel.app";

function parseSiteUrl(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_SITE_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return DEFAULT_SITE_URL;
    return trimmed.replace(/\/+$/, "");
  } catch {
    return DEFAULT_SITE_URL;
  }
}

/** The public address of the web app (link previews, sitemap). Set NEXT_PUBLIC_SITE_URL in production. */
export const siteUrl = parseSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
