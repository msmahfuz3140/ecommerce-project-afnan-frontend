import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { LIVE_BACKEND_API } from "@/lib/api";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const resolvedParams = await context.params;
    const { id } = resolvedParams;
    const { searchParams } = new URL(request.url);
    const authHeader = request.headers.get("authorization");
    const forceFresh = Boolean(authHeader || searchParams.has("_t"));

    const headers: Record<string, string> = {};
    if (authHeader) {
      headers["Authorization"] = authHeader;
      headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
    }

    const res = await fetch(`${LIVE_BACKEND_API}/products/${encodeURIComponent(id)}`, {
      ...(forceFresh
        ? { cache: "no-store" as const }
        : { next: { revalidate: 30, tags: ["products", `product-${id}`] } }),
      headers,
    });

    if (res.ok) {
      const data = await res.json();
      return NextResponse.json(data, {
        status: 200,
        headers: {
          Vary: "Authorization",
          "Cache-Control": forceFresh
            ? "no-store, no-cache, must-revalidate"
            : "public, s-maxage=30, stale-while-revalidate=120",
        },
      });
    }

    return NextResponse.json({ success: false, message: "Product not found" }, { status: 404 });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || "Failed to fetch product" },
      { status: 500 }
    );
  }
}

async function handleMutation(
  method: "PUT" | "PATCH" | "DELETE",
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const resolvedParams = await context.params;
    const { id } = resolvedParams;
    const authHeader = request.headers.get("authorization");

    const headers: Record<string, string> = {};
    if (authHeader) {
      headers["Authorization"] = authHeader;
    }

    let bodyStr: string | undefined;
    if (method !== "DELETE") {
      headers["Content-Type"] = "application/json";
      const body = await request.json();
      bodyStr = JSON.stringify(body);
    }

    const res = await fetch(`${LIVE_BACKEND_API}/products/${encodeURIComponent(id)}`, {
      method,
      headers,
      body: bodyStr,
    });

    const data = await res.json().catch(() => ({
      success: false,
      message: "Invalid response from backend",
    }));

    if (res.ok && data.success) {
      revalidateTag("products", "max");
      revalidateTag(`product-${id}`, "max");
      revalidatePath("/");
      revalidatePath("/product/[slug]", "page");
    }

    return NextResponse.json(data, { status: res.status });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || `Failed to ${method} product` },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleMutation("PUT", request, context);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleMutation("PATCH", request, context);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleMutation("DELETE", request, context);
}
