import "server-only";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import type { BookingStore } from "./store";

export const json = (body: unknown, status = 200): NextResponse => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

export const fail = (status: number, error: string, extra?: Record<string, unknown>): NextResponse => json({ error, ...extra }, status);

/** Reads a JSON body of at most `limit` bytes; null if missing, too big or not JSON. */
export async function readJson(request: Request, limit = 8_000): Promise<unknown> {
  // Refuse an announced oversized body before reading it into memory.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > limit) return null;
  const text = await request.text().catch(() => "");
  if (!text || text.length > limit) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Small per-IP limiter against button mashing and casual abuse. It lives in
 * one server instance's memory, so it is a speed bump, not a wall.
 */
const clientIp = (request: Request): string =>
  request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
  request.headers.get("x-real-ip")?.trim() ||
  request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
  "local";

const hits = new Map<string, number[]>();
export function rateLimited(request: Request, key: string, max: number, windowMs: number): boolean {
  const id = `${key}:${clientIp(request)}`;
  const now = Date.now();
  const recent = (hits.get(id) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(id, recent);
    return true;
  }
  recent.push(now);
  hits.set(id, recent);
  if (hits.size > 5000) {
    for (const [k, times] of hits) {
      if (times.every((t) => now - t >= windowMs)) hits.delete(k);
    }
    if (hits.size > 5000) {
      const oldest = hits.keys().next().value;
      if (oldest !== undefined) hits.delete(oldest);
    }
  }
  return false;
}

/**
 * Shared rate limiter backed by the store (Postgres across serverless instances,
 * memory locally). Hashes the client IP so raw addresses are never stored.
 * Falls back to the per-instance limiter if the database call fails.
 */
export async function rateLimitedDurable(store: BookingStore, request: Request, key: string, max: number, windowMs: number): Promise<boolean> {
  const hashed = createHash("sha256").update(clientIp(request)).digest("hex").slice(0, 16);
  try {
    return await store.hitRateLimit(`${key}:${hashed}`, max, windowMs);
  } catch (error) {
    log("warn", "rate_limit_fallback", { key, error: String(error) });
    return rateLimited(request, key, max, windowMs);
  }
}

/** One line of JSON per event, searchable in Vercel's logs. */
export const log = (level: "info" | "warn" | "error", msg: string, data: Record<string, unknown> = {}): void => {
  const line = JSON.stringify({ level, msg, ...data });
  if (level === "error") console.error(line);
  else console.log(line);
};
