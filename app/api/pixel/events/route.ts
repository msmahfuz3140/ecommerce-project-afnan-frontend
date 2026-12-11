import { NextRequest, NextResponse } from "next/server";
import {
  appendLocalPixelEvent,
  getBackendApiBase,
  normalizeLocalPixelEvent,
} from "@/lib/server/pixelStore";

export const dynamic = "force-dynamic";

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();
const WINDOW_MS = 60 * 1000;
const MAX_EVENTS = 150;

const isRateLimited = (key: string): boolean => {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > MAX_EVENTS;
};

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    if (isRateLimited(ip)) {
      return NextResponse.json(
        { success: false, message: "Too many tracking events." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const event = normalizeLocalPixelEvent(body);
    if (!event) {
      return NextResponse.json(
        { success: false, message: "Invalid tracking event payload." },
        { status: 400 }
      );
    }

    // Always keep a local copy for the dashboard fallback.
    await appendLocalPixelEvent(event);

    // Forward to the primary backend store. Failure is non-fatal.
    try {
      await fetch(`${getBackendApiBase()}/analytics/pixel/events`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": request.headers.get("user-agent") || "",
          "X-Forwarded-For": ip,
        },
        body: JSON.stringify(event),
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Local copy already recorded the event.
    }

    return NextResponse.json({ success: true, received: event.eventName }, { status: 201 });
  } catch {
    return NextResponse.json(
      { success: false, message: "Failed to record tracking event." },
      { status: 500 }
    );
  }
}
