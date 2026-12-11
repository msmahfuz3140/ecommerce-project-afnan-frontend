"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Eye,
  Users,
  ShoppingCart,
  Wallet,
  ArrowUpRight,
  Settings,
  Loader2,
} from "lucide-react";
import { adminGetPixelAnalytics } from "@/lib/api";
import type { PixelAnalyticsResponse } from "@/types";

export function PixelOverviewCard() {
  const [data, setData] = useState<PixelAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    adminGetPixelAnalytics("7days").then((res) => {
      if (!mounted) return;
      setData(res.success ? res : null);
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const summary = data?.summary;
  const tracking = data?.tracking;

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-sm">
              Meta Pixel ট্র্যাকিং ওভারভিউ (গত ৭ দিন)
            </h3>
            <p className="text-[11px] text-slate-500">
              ভিজিটর, পেজ ভিউ এবং কনভার্সন ইভেন্টের সারসংক্ষেপ
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {tracking && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black border ${
                tracking.status === "active"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : tracking.status === "disabled"
                  ? "bg-rose-50 text-rose-700 border-rose-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  tracking.status === "active"
                    ? "bg-emerald-500 animate-pulse"
                    : tracking.status === "disabled"
                    ? "bg-rose-500"
                    : "bg-amber-500"
                }`}
              />
              {tracking.status === "active"
                ? "ট্র্যাকিং সক্রিয়"
                : tracking.status === "disabled"
                ? "পিক্সেল নিষ্ক্রিয়"
                : "ইভেন্টের অপেক্ষায়"}
            </span>
          )}
          <Link
            href="/admin/settings"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 transition-colors"
          >
            <Settings className="w-3 h-3" />
            সেটিংস
          </Link>
          <Link
            href="/admin/analytics"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-[11px] font-bold text-white transition-colors"
          >
            বিস্তারিত
            <ArrowUpRight className="w-3 h-3" />
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center text-slate-400 gap-2 text-xs">
          <Loader2 className="w-4 h-4 animate-spin" />
          পিক্সেল ডেটা লোড হচ্ছে...
        </div>
      ) : !data ? (
        <div className="py-6 text-center text-xs text-slate-400">
          পিক্সেল অ্যানালিটিক্স লোড করা যায়নি। অ্যাডমিন লগইন ও Pixel সেটিংস চেক করুন।
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[10px] font-bold uppercase tracking-wider">পেজ ভিউ</span>
              <Eye className="w-4 h-4 text-blue-600" />
            </div>
            <p className="text-xl font-black text-slate-900 mt-1">
              {(summary?.pageViews || 0).toLocaleString()}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[10px] font-bold uppercase tracking-wider">ভিজিটর</span>
              <Users className="w-4 h-4 text-indigo-600" />
            </div>
            <p className="text-xl font-black text-slate-900 mt-1">
              {(summary?.uniqueVisitors || 0).toLocaleString()}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[10px] font-bold uppercase tracking-wider">অর্ডার</span>
              <ShoppingCart className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-xl font-black text-slate-900 mt-1">
              {(summary?.purchase || 0).toLocaleString()}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[10px] font-bold uppercase tracking-wider">বিক্রয়</span>
              <Wallet className="w-4 h-4 text-[#df2d4d]" />
            </div>
            <p className="text-xl font-black text-slate-900 mt-1">
              ৳{(summary?.purchaseValue || 0).toLocaleString()}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
