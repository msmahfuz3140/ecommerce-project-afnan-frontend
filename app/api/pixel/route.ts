import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { promises as fs } from "fs";
import path from "path";
import { verifyAdminRequest } from "@/lib/server/pixelStore";

const LIVE_BACKEND_API = "https://ecommerce-project-afnan-backend.vercel.app/api";
const BACKEND_API = (process.env.NEXT_PUBLIC_API_URL || LIVE_BACKEND_API).replace(/\/$/, "");
const DEFAULT_PIXEL_ID = "1689586256235575";
const DATA_FILE = path.join(process.cwd(), ".data", "pixel-config.json");

export interface PixelConfigPayload {
  pixelId: string;
  enabled: boolean;
  updatedAt: string;
}

// In-memory fallback for serverless environments where filesystem is read-only
let memoryPixelConfig: PixelConfigPayload | null = null;

async function readLocalConfig(): Promise<PixelConfigPayload | null> {
  if (memoryPixelConfig) return memoryPixelConfig;
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      memoryPixelConfig = {
        pixelId: String(parsed.pixelId || ""),
        enabled: Boolean(parsed.enabled),
        updatedAt: String(parsed.updatedAt || new Date().toISOString()),
      };
      return memoryPixelConfig;
    }
  } catch {
    // file does not exist yet
  }
  return null;
}

async function writeLocalConfig(config: PixelConfigPayload): Promise<void> {
  memoryPixelConfig = config;
  try {
    await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
    await fs.writeFile(DATA_FILE, JSON.stringify(config, null, 2), "utf8");
  } catch {
    // Ignore on read-only filesystems (e.g. Vercel serverless)
  }
}

export async function GET() {
  // 1. Try remote backend first (durable, shared across deployments)
  try {
    const res = await fetch(`${BACKEND_API}/settings/pixel`, {
      next: { revalidate: 30, tags: ["pixel"] },
    });
    if (res.ok) {
      const data = await res.json();
      const cfg = data?.pixelSettings || data?.settings || data;
      if (cfg && typeof cfg.pixelId === "string") {
        const normalized: PixelConfigPayload = {
          pixelId: cfg.pixelId.trim(),
          enabled: Boolean(cfg.enabled),
          updatedAt: cfg.updatedAt || new Date().toISOString(),
        };
        memoryPixelConfig = normalized;
        return NextResponse.json(
          { success: true, source: "backend", pixelSettings: normalized },
          {
            headers: {
              "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
            },
          }
        );
      }
    }
  } catch {
    // Fall back to local/env config
  }

  // 2. Local persisted config or env/default fallback
  const local = await readLocalConfig();
  if (local) {
    return NextResponse.json(
      { success: true, source: "local", pixelSettings: local },
      {
        headers: {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
        },
      }
    );
  }

  const envPixelId = (process.env.NEXT_PUBLIC_META_PIXEL_ID || DEFAULT_PIXEL_ID).trim();
  return NextResponse.json(
    {
      success: true,
      source: "env",
      pixelSettings: {
        pixelId: envPixelId,
        enabled: Boolean(envPixelId),
        updatedAt: new Date().toISOString(),
      },
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
      },
    }
  );
}

export async function PUT(request: NextRequest) {
  try {
    // Admin-only: never allow anonymous visitors to change tracking settings.
    const isAdmin = await verifyAdminRequest(request);
    if (!isAdmin) {
      return NextResponse.json(
        { success: false, message: "Unauthorized: admin access required." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const pixelId = String(body?.pixelId || "").replace(/\s+/g, "").trim();
    const enabled = Boolean(body?.enabled);

    if (pixelId && !/^\d{5,25}$/.test(pixelId)) {
      return NextResponse.json(
        {
          success: false,
          message: "সঠিক Meta Pixel ID দিন (শুধুমাত্র সংখ্যা, সাধারণত ১৫-১৬ ডিজিট)।",
        },
        { status: 400 }
      );
    }

    if (enabled && !pixelId) {
      return NextResponse.json(
        {
          success: false,
          message: "Pixel চালু (Enable) করতে একটি বৈধ Meta Pixel ID প্রদান করুন।",
        },
        { status: 400 }
      );
    }

    let updatedConfig: PixelConfigPayload = {
      pixelId,
      enabled,
      updatedAt: new Date().toISOString(),
    };

    // Sync to the backend database first (primary source of truth).
    const authHeader = request.headers.get("authorization");
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (authHeader) headers["Authorization"] = authHeader;

      const remote = await fetch(`${BACKEND_API}/settings/pixel`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ pixelId, enabled }),
        cache: "no-store",
      });

      if (remote.ok) {
        const remoteData = await remote.json().catch(() => null);
        if (remoteData?.pixelSettings) {
          updatedConfig = {
            pixelId: String(remoteData.pixelSettings.pixelId || pixelId),
            enabled: Boolean(remoteData.pixelSettings.enabled),
            updatedAt: remoteData.pixelSettings.updatedAt || new Date().toISOString(),
          };
        }
      }
    } catch {
      // Remote backend may be briefly unavailable; local persistence still succeeds.
    }

    await writeLocalConfig(updatedConfig);

    try {
      revalidateTag("pixel", "max");
      revalidatePath("/", "layout");
    } catch {
      // ignore
    }

    return NextResponse.json({
      success: true,
      message: enabled
        ? "Meta Pixel সফলভাবে সেভ ও সক্রিয় করা হয়েছে!"
        : "Meta Pixel সেটিংস সংরক্ষণ করা হয়েছে (নিষ্ক্রিয় অবস্থায়)।",
      pixelSettings: updatedConfig,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Failed to save Pixel settings",
      },
      { status: 500 }
    );
  }
}
