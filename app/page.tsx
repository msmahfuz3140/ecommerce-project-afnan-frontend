import React, { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { fetchProducts, fetchActiveOffers } from "@/lib/api";
import { HomeClient } from "@/components/home/HomeClient";

export const revalidate = 30;

const DEFAULT_NOTICE_TEXT =
  "⭐ GAXIN MART স্পেশাল অফার! সারা বাংলাদেশে ক্যাশ অন ডেলিভারি (Cash on Delivery) সুবিধা। WhatsApp অর্ডার ও হেল্পলাইন: 01356584296";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; search?: string; isOffer?: string }>;
}) {
  const params = await searchParams;
  const category = params?.category || "all";
  const search = params?.search || "";
  const isOffer = params?.isOffer === "true";

  const [prodRes, offerRes] = await Promise.all([
    fetchProducts({
      category: category !== "all" ? category : undefined,
      search: search || undefined,
      isOffer: isOffer ? true : undefined,
      sort: "latest",
    }),
    fetchActiveOffers(),
  ]);

  const initialProducts = Array.isArray(prodRes?.products) ? prodRes.products : [];
  const initialBanners = Array.isArray(offerRes?.banners) ? offerRes.banners : [];
  const initialNoticeText =
    offerRes?.notices?.[0]?.noticeText || DEFAULT_NOTICE_TEXT;

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center text-slate-400 gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#df2d4d]" />
          <p className="text-xs font-semibold">GAXIN MART লোড হচ্ছে...</p>
        </div>
      }
    >
      <HomeClient
        initialProducts={initialProducts}
        initialBanners={initialBanners}
        initialNoticeText={initialNoticeText}
        initialCategory={category}
        initialSearch={search}
        initialIsOffer={isOffer}
      />
    </Suspense>
  );
}
