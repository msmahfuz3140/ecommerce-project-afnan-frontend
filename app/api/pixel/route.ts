import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { promises as fs } from "fs";
import path from "path";

const LIVE_BACKEND_API = "https://ecommerce-project-afnan-backend.vercel.app/api";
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
  // 1. Try remote backend first
  try {
    const res = await fetch(`${LIVE_BACKEND_API}/settings/pixel`, {
      next: { revalidate: 60, tags: ["pixel"] },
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
          { success: true, pixelSettings: normalized },
          {
            headers: {
              "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
            },
          }
        );
      }
    }
  } catch {
    // Fall back to local/env config
  }

  // 2. Local persisted config or env fallback
  const local = await readLocalConfig();
  if (local) {
    return NextResponse.json(
      { success: true, pixelSettings: local },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      }
    );
  }

  const envPixelId = (process.env.NEXT_PUBLIC_META_PIXEL_ID || "").trim();
  return NextResponse.json(
    {
      success: true,
      pixelSettings: {
        pixelId: envPixelId,
        enabled: Boolean(envPixelId),
        updatedAt: new Date().toISOString(),
      },
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    }
  );
}

export async function PUT(request: NextRequest) {
  try {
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

    const updatedConfig: PixelConfigPayload = {
      pixelId,
      enabled,
      updatedAt: new Date().toISOString(),
    };

    // Sync to remote backend if endpoint exists
    const authHeader = request.headers.get("authorization");
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (authHeader) headers["Authorization"] = authHeader;

      await fetch(`${LIVE_BACKEND_API}/settings/pixel`, {
        method: "PUT",
        headers,
        body: JSON.stringify(updatedConfig),
      });
    } catch {
      // Remote backend may not have /settings/pixel yet; local persistence still succeeds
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
        ? "Meta Pixel সফলভাবে সেভ ও সক্রিয় করা হয়েছে!"
        : "Meta Pixel সেটিংস সংরক্ষণ করা হয়েছে (নিষ্ক্রিয় অবস্থায়)।",
      pixelSettings: updatedConfig,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to save Pixel settings" },
      { status: 500 }
    );
  }
}
