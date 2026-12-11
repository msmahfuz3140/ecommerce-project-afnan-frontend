import { NextResponse } from "next/server";
import { getOffersData } from "@/lib/mockData";
import { LIVE_BACKEND_API } from "@/lib/api";

export async function GET() {
  try {
    const res = await fetch(`${LIVE_BACKEND_API}/offers/active`, {
      next: { revalidate: 60, tags: ["offers"] },
    });

    if (res.ok) {
      const data = await res.json();
      if (data && (data.banners?.length > 0 || data.notices?.length > 0)) {
        return NextResponse.json(data, {
          headers: {
            "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
          },
        });
      }
    }
  } catch {
    // Fallback to mock offers below
  }

  try {
    const { banners, notices } = getOffersData();
    return NextResponse.json(
      {
        success: true,
        banners,
        notices,
        source: "fallback",
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || "Failed to fetch offers" },
      { status: 500 }
    );
  }
}
