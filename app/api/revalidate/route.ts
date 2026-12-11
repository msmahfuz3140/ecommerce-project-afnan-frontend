import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { paths = [], tags = [] } = body as {
      paths?: string[];
      tags?: string[];
    };

    const defaultTags = ["products", "offers", "settings", "pixel"];
    const tagsToRevalidate = Array.from(new Set([...defaultTags, ...tags]));

    for (const tag of tagsToRevalidate) {
      try {
        revalidateTag(tag, "max");
      } catch {
        // ignore individual tag errors
      }
    }

    revalidatePath("/", "layout");
    revalidatePath("/");
    revalidatePath("/product/[slug]", "page");

    for (const path of paths) {
      if (typeof path === "string" && path.startsWith("/")) {
        revalidatePath(path);
      }
    }

    return NextResponse.json({
      success: true,
      revalidated: true,
      tags: tagsToRevalidate,
      timestamp: Date.now(),
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || "Revalidation failed" },
      { status: 500 }
    );
  }
}
