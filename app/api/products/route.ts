import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { LIVE_BACKEND_API } from "@/lib/api";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const authHeader = request.headers.get("authorization");
    const forceFresh = Boolean(authHeader || searchParams.has("_t"));

    const headers: Record<string, string> = {};
    if (authHeader) {
      headers["Authorization"] = authHeader;
      headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
    }

    const res = await fetch(`${LIVE_BACKEND_API}/products?${searchParams.toString()}`, {
      // Anonymous catalogue reads are shared; admin/forced reads bypass caches.
      ...(forceFresh
        ? { cache: "no-store" as const }
        : { next: { revalidate: 30, tags: ["products"] } }),
      headers,
    });

    if (res.ok) {
      const data = await res.json();
      return NextResponse.json(data, {
        status: 200,
        headers: {
          Vary: "Authorization",
          "Cache-Control": forceFresh
            ? "no-store, no-cache, must-revalidate, proxy-revalidate"
            : "public, s-maxage=30, stale-while-revalidate=120",
        },
      });
    }

    return NextResponse.json({
      success: true,
      count: 0,
      total: 0,
      products: [],
    });
  } catch {
    return NextResponse.json({
      success: true,
      count: 0,
      total: 0,
      products: [],
    });
  }
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get("authorization");
    const body = await request.json();

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (authHeader) {
      headers["Authorization"] = authHeader;
    }

    const res = await fetch(`${LIVE_BACKEND_API}/products`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({
      success: false,
      message: "Invalid response from backend",
    }));

    if (res.ok && data.success) {
      revalidateTag("products", "max");
      revalidatePath("/");
    }

    return NextResponse.json(data, { status: res.status });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to create product" },
      { status: 500 }
    );
  }
}
