"use client";

import React, { useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { HeroBanner } from "@/components/home/HeroBanner";
import { CategoryChips } from "@/components/home/CategoryChips";
import { FlashSale } from "@/components/home/FlashSale";
import { ProductCard } from "@/components/product/ProductCard";
import { fetchProducts, fetchActiveOffers } from "@/lib/api";
import { Product, Offer } from "@/types";
import { Zap, Sparkles, Shirt, Layers, SlidersHorizontal, Loader2 } from "lucide-react";

const CartDrawer = dynamic(
  () => import("@/components/cart/CartDrawer").then((m) => m.CartDrawer),
  { ssr: false }
);
const CashOnDeliveryModal = dynamic(
  () => import("@/components/checkout/CashOnDeliveryModal").then((m) => m.CashOnDeliveryModal),
  { ssr: false }
);
const TrackOrderModal = dynamic(
  () => import("@/components/track/TrackOrderModal").then((m) => m.TrackOrderModal),
  { ssr: false }
);

interface HomeClientProps {
  initialProducts: Product[];
  initialBanners: Offer[];
  initialNoticeText: string;
  initialCategory?: string;
  initialSearch?: string;
  initialIsOffer?: boolean;
}

export function HomeClient({
  initialProducts,
  initialBanners,
  initialNoticeText,
  initialCategory = "all",
  initialSearch = "",
  initialIsOffer = false,
}: HomeClientProps) {
  const searchParams = useSearchParams();
  const categoryParam = searchParams.get("category") || initialCategory || "all";
  const searchQuery = searchParams.get("search") ?? initialSearch;
  const isOfferParam = searchParams.has("isOffer")
    ? searchParams.get("isOffer") === "true"
    : initialIsOffer;

  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [banners, setBanners] = useState<Offer[]>(initialBanners);
  const [noticeText, setNoticeText] = useState(initialNoticeText);
  const [loading, setLoading] = useState(false);
  const [sortBy, setSortBy] = useState("latest");
  const [trackModalOpen, setTrackModalOpen] = useState(false);
  const [trackInitialQuery, setTrackInitialQuery] = useState("");

  // Track initial SSR params so we don't duplicate-fetch on first mount
  const isFirstRender = useRef(true);
  const prevKey = useRef(`${initialCategory}|${initialSearch}|${initialIsOffer}|latest`);

  // Global listener to trigger track order modal from anywhere
  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.query) {
        setTrackInitialQuery(e.detail.query);
      }
      setTrackModalOpen(true);
    };
    window.addEventListener("open-track-order", handler);
    return () => window.removeEventListener("open-track-order", handler);
  }, []);

  // Re-fetch only when filter/sort changes or when client cache was invalidated
  useEffect(() => {
    const currentKey = `${categoryParam}|${searchQuery}|${isOfferParam}|${sortBy}`;

    if (isFirstRender.current) {
      isFirstRender.current = false;
      // If SSR returned empty (e.g. cold build) or params match initial, skip redundant fetch when we already have data
      if (currentKey === prevKey.current && initialProducts.length > 0) {
        return;
      }
    }

    prevKey.current = currentKey;

    const loadData = async () => {
      setLoading(true);
      try {
        const [prodRes, offerRes] = await Promise.all([
          fetchProducts({
            category: categoryParam !== "all" ? categoryParam : undefined,
            search: searchQuery || undefined,
            isOffer: isOfferParam ? true : undefined,
            sort: sortBy,
          }),
          banners.length === 0 ? fetchActiveOffers() : Promise.resolve(null),
        ]);

        if (prodRes && prodRes.products) {
          setProducts(prodRes.products);
        }

        if (offerRes) {
          if (offerRes.banners && offerRes.banners.length > 0) {
            setBanners(offerRes.banners);
          }
          if (offerRes.notices && offerRes.notices.length > 0 && offerRes.notices[0].noticeText) {
            setNoticeText(offerRes.notices[0].noticeText);
          }
        }
      } catch (err) {
        console.error("Error loading home data:", err);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [categoryParam, searchQuery, isOfferParam, sortBy]);

  // Auto scroll to products section when category is selected or redirected from hero banner
  useEffect(() => {
    if (typeof window !== "undefined") {
      const isHashTarget = window.location.hash === "#products-section";
      const isSpecificFilter = (categoryParam !== "all" || isOfferParam) && !searchQuery;
      if (isHashTarget || isSpecificFilter) {
        const timer = setTimeout(() => {
          const el = document.getElementById("products-section");
          if (el) {
            el.scrollIntoView({ behavior: "smooth" });
          }
        }, 200);
        return () => clearTimeout(timer);
      }
    }
  }, [categoryParam, isOfferParam, searchQuery]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <Navbar
        noticeText={noticeText}
        onOpenTrackModal={() => setTrackModalOpen(true)}
      />

      <main className="flex-1 pb-16">
        {!searchQuery && categoryParam === "all" && !isOfferParam && (
          <HeroBanner banners={banners} />
        )}

        <CategoryChips
          activeCategory={categoryParam}
          isOfferFilter={isOfferParam}
        />

        {!searchQuery && categoryParam === "all" && !isOfferParam && products.length > 0 && (
          <FlashSale products={products} />
        )}

        <div id="products-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 scroll-mt-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-200">
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 flex items-center gap-2">
                {searchQuery ? (
                  <>
                    <span className="text-slate-500 font-normal">সার্চ ফলাফল:</span> &ldquo;{searchQuery}&rdquo;
                  </>
                ) : isOfferParam ? (
                  <>
                    <Sparkles className="w-5 h-5 text-[#df2d4d]" />
                    বিশেষ অফারের পণ্যসমূহ (Hot Offers)
                  </>
                ) : categoryParam === "mens-fashion" ? (
                  <>
                    <Shirt className="w-5 h-5 text-blue-600" />
                    পুরুষদের ফ্যাশন (Men&apos;s Fashion)
                  </>
                ) : categoryParam === "womens-fashion" ? (
                  <>
                    <Sparkles className="w-5 h-5 text-pink-600" />
                    মহিলাদের ফ্যাশন (Women&apos;s Fashion)
                  </>
                ) : categoryParam === "home-lifestyle" ? (
                  <>
                    <Layers className="w-5 h-5 text-amber-600" />
                    হোম ও লাইফস্টাইল (Home & Lifestyle)
                  </>
                ) : categoryParam === "gadgets-electronics" ? (
                  <>
                    <Zap className="w-5 h-5 text-cyan-600" />
                    গ্যাজেটস ও ইলেকট্রনিক্স (Gadgets & Electronics)
                  </>
                ) : categoryParam === "others" ? (
                  <>
                    <Layers className="w-5 h-5 text-emerald-600" />
                    অন্যান্য সামগ্রী (Other&apos;s)
                  </>
                ) : categoryParam === "kids-zone" ? (
                  <>
                    <Sparkles className="w-5 h-5 text-violet-600" />
                    কিডস জোন (Kids Zone)
                  </>
                ) : (
                  <>
                    <Layers className="w-5 h-5 text-[#df2d4d]" />
                    সকল প্রিমিয়াম পণ্য (All Products)
                  </>
                )}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ক্যাশ অন ডেলিভারিতে অর্ডার করুন — পণ্য হাতে পেয়ে মূল্য পরিশোধ করুন
              </p>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto text-xs">
              <SlidersHorizontal className="w-4 h-4 text-slate-500" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 font-semibold text-slate-700 focus:outline-none focus:border-[#df2d4d]"
              >
                <option value="latest">নতুন পণ্য আগে</option>
                <option value="price_asc">মূল্য: কম থেকে বেশি</option>
                <option value="price_desc">মূল্য: বেশি থেকে কম</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-[#df2d4d]" />
              <p className="text-xs font-semibold">পণ্য লোড হচ্ছে, অনুগ্রহ করে অপেক্ষা করুন...</p>
            </div>
          ) : products.length === 0 ? (
            <div className="py-16 text-center text-slate-500 bg-white rounded-3xl border border-slate-200 p-8 max-w-md mx-auto">
              <div className="w-16 h-16 rounded-full bg-rose-50 text-[#df2d4d] flex items-center justify-center mx-auto mb-3">
                <Layers className="w-8 h-8" />
              </div>
              <h3 className="font-bold text-slate-800 text-sm">কোনো পণ্য পাওয়া যায়নি!</h3>
              <p className="text-xs text-slate-400 mt-1">
                অন্য কোনো ক্যাটাগরি বা সঠিক কীওয়ার্ড দিয়ে সার্চ করার চেষ্টা করুন।
              </p>
            </div>
          ) : (
            <div
              key={`${categoryParam}-${searchQuery}-${sortBy}-${products.length}`}
              className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5"
            >
              {products.map((product, idx) => (
                <ProductCard key={product._id} product={product} index={idx} />
              ))}
            </div>
          )}
        </div>
      </main>

      <CartDrawer />
      <CashOnDeliveryModal />
      <TrackOrderModal
        isOpen={trackModalOpen}
        initialQuery={trackInitialQuery}
        onClose={() => {
          setTrackModalOpen(false);
          setTrackInitialQuery("");
        }}
      />

      <Footer />
    </div>
  );
}
