import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import {
  computeLocalPixelAnalytics,
  getBackendApiBase,
  parsePixelRange,
  readLocalPixelEvents,
  verifyAdminRequest,
} from "@/lib/server/pixelStore";

export const dynamic = "force-dynamic";

const DATA_FILE = path.join(process.cwd(), ".data", "pixel-config.json");
const DEFAULT_PIXEL_ID = "1689586256235575";

const readLocalPixelSettings = async (): Promise<{
  pixelId: string;
  enabled: boolean;
  updatedAt?: string;
}> => {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return {
        pixelId: String(parsed.pixelId || ""),
        enabled: Boolean(parsed.enabled),
        updatedAt: parsed.updatedAt,
      };
    }
  } catch {
    // no local config
  }

  const envPixelId = (process.env.NEXT_PUBLIC_META_PIXEL_ID || DEFAULT_PIXEL_ID).trim();
  return {
    pixelId: envPixelId,
    enabled: Boolean(envPixelId),
    updatedAt: new Date().toISOString(),
  };
};

export async function GET(request: NextRequest) {
  try {
    const isAdmin = await verifyAdminRequest(request);
    if (!isAdmin) {
      return NextResponse.json(
        { success: false, message: "Unauthorized: admin access required." },
        { status: 401 }
      );
    }

    const { searchParams } = request.nextUrl;
    const range = searchParams.get("range") || "7days";
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");

    const query = new URLSearchParams();
    query.set("range", range);
    if (startDate) query.set("startDate", startDate);
    if (endDate) query.set("endDate", endDate);

    // Primary: backend analytics (MongoDB backed).
    try {
      const res = await fetch(`${getBackendApiBase()}/analytics/pixel?${query.toString()}`, {
        headers: {
          Authorization: request.headers.get("authorization") || "",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const remote = await res.json();
        if (remote?.success) {
          const localEvents = await readLocalPixelEvents();
          const localCount = localEvents.length;
          if (remote?.summary?.eventsTotal > 0 || localCount === 0) {
            return NextResponse.json(remote, {
              headers: { "Cache-Control": "no-store" },
            });
          }
        }
      }
    } catch {
      // Fall back to local.
    }

    const parsedRange = parsePixelRange(range, startDate, endDate);
    const allEvents = await readLocalPixelEvents();
    const filtered = allEvents.filter((e) => {
      const created = new Date(e.createdAt);
      return created >= parsedRange.start && created <= parsedRange.end;
    });
    const settings = await readLocalPixelSettings();

    const result = computeLocalPixelAnalytics(filtered, parsedRange, settings);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Failed to load Pixel analytics." },
      { status: 500 }
    );
  }
}
