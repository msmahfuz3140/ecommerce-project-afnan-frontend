"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Eye,
  Users,
  ShoppingCart,
  Wallet,
  RefreshCw,
  Download,
  Globe,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Settings,
  ExternalLink,
  MousePointerClick,
  Clock,
  TrendingUp,
} from "lucide-react";
import { adminGetPixelAnalytics } from "@/lib/api";
import type { PixelAnalyticsDay, PixelAnalyticsResponse } from "@/types";

const emptyData: PixelAnalyticsResponse = {
  success: false,
  range: "7days",
  startDate: new Date().toISOString(),
  endDate: new Date().toISOString(),
  tracking: {
    pixelId: "",
    enabled: false,
    updatedAt: null,
    lastEventAt: null,
    eventsLast24h: 0,
    status: "idle",
  },
  summary: {
    pageViews: 0,
    uniqueVisitors: 0,
    sessions: 0,
    viewContent: 0,
    addToCart: 0,
    initiateCheckout: 0,
    purchase: 0,
    purchaseValue: 0,
    eventsTotal: 0,
    conversionRate: 0,
  },
  daily: [],
  trafficSources: [],
  topPages: [],
  recentEvents: [],
};

const formatDateTime = (value?: string | null): string => {
  if (!value) return "এখনো কোনো ইভেন্ট পাওয়া যায়নি";
  const date = new Date(value);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const eventLabels: Record<string, string> = {
  PageView: "পেজ ভিউ",
  ViewContent: "প্রোডাক্ট ভিউ",
  AddToCart: "কার্টে যোগ",
  InitiateCheckout: "চেকআউট শুরু",
  Purchase: "অর্ডার সম্পন্ন",
};

export default function AdminPixelAnalyticsPage() {
  const [range, setRange] = useState("7days");
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<PixelAnalyticsResponse>(emptyData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);

  const loadAnalytics = useCallback(
    async (selectedRange: string) => {
      setLoading(true);
      setError("");
      try {
        const res = await adminGetPixelAnalytics(
          selectedRange,
          selectedRange === "custom" ? customStart : undefined,
          selectedRange === "custom" ? customEnd : undefined
        );
        setData(res);
        if (!res.success) {
          setError(res.message || "পিক্সেল অ্যানালিটিক্স লোড করা যায়নি।");
        }
        setLastRefreshed(new Date());
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "পিক্সেল অ্যানালিটিক্স লোড করা যায়নি।";
        setError(message);
      } finally {
        setLoading(false);
      }
    },
    [customStart, customEnd]
  );

  useEffect(() => {
    let cancelled = false;
    // Run after the effect body so React can finish the current render first.
    queueMicrotask(() => {
      if (!cancelled) loadAnalytics(range);
    });
    return () => {
      cancelled = true;
    };
  }, [range, loadAnalytics]);

  const summary = data.summary;
  const tracking = data.tracking;

  const statusInfo =
    tracking.status === "active"
      ? {
          label: "সক্রিয়ভাবে ট্র্যাকিং হচ্ছে",
          className: "bg-emerald-50 text-emerald-700 border-emerald-200",
          dot: "bg-emerald-500",
        }
      : tracking.status === "disabled"
      ? {
          label: "পিক্সেল নিষ্ক্রিয় আছে",
          className: "bg-rose-50 text-rose-700 border-rose-200",
          dot: "bg-rose-500",
        }
      : {
          label: "কনফিগার করা আছে, নতুন ইভেন্টের অপেক্ষায়",
          className: "bg-amber-50 text-amber-700 border-amber-200",
          dot: "bg-amber-500",
        };

  const funnel = [
    { label: "PageView", value: summary.pageViews, color: "bg-blue-500", icon: Eye },
    { label: "ViewContent", value: summary.viewContent, color: "bg-indigo-500", icon: MousePointerClick },
    { label: "AddToCart", value: summary.addToCart, color: "bg-amber-500", icon: ShoppingCart },
    { label: "InitiateCheckout", value: summary.initiateCheckout, color: "bg-orange-500", icon: TrendingUp },
    { label: "Purchase", value: summary.purchase, color: "bg-emerald-600", icon: Wallet },
  ];

  const maxFunnel = Math.max(1, ...funnel.map((f) => f.value));

  const exportCsv = () => {
    if (!data.daily.length) return;
    const header = [
      "Date",
      "PageViews",
      "UniqueVisitors",
      "ViewContent",
      "AddToCart",
      "InitiateCheckout",
      "Purchases",
      "PurchaseValue_BDT",
    ];
    const rows = data.daily.map((d: PixelAnalyticsDay) => [
      d.date,
      d.pageViews,
      d.visitors,
      d.viewContent,
      d.addToCart,
      d.initiateCheckout,
      d.purchases,
      d.purchaseValue,
    ]);
    const csv = [header, ...rows].map((row) => row.join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `meta-pixel-report-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const rangeButtons = useMemo(
    () => [
      { value: "today", label: "আজ" },
      { value: "7days", label: "গত ৭ দিন" },
      { value: "30days", label: "গত ৩০ দিন" },
      { value: "all", label: "সর্বমোট" },
    ],
    []
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <Activity className="w-6 h-6 text-[#df2d4d]" />
            Meta Pixel অ্যানালিটিক্স
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            পেজ ভিউ, ভিজিটর, ট্রাফিক সোর্স এবং কনভার্সন ইভেন্টের রিয়েল-টাইম রিপোর্ট
          </p>
        </div>

        <div className="flex items-center gap-2 self-stretch lg:self-auto flex-wrap">
          <Link
            href="/admin/settings"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Settings className="w-3.5 h-3.5" />
            Pixel সেটিংস
          </Link>
          <button
            onClick={() => loadAnalytics(range)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            রিফ্রেশ
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-2xl border border-slate-200 overflow-x-auto">
          {rangeButtons.map((btn) => (
            <button
              key={btn.value}
              onClick={() => setRange(btn.value)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                range === btn.value
                  ? "bg-[#df2d4d] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white"
              }`}
            >
              {btn.label}
            </button>
          ))}
          <button
            onClick={() => {
              if (range === "custom") loadAnalytics("custom");
              else setRange("custom");
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              range === "custom"
                ? "bg-[#df2d4d] text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900 hover:bg-white"
            }`}
          >
            কাস্টম তারিখ
          </button>
        </div>

        {range === "custom" ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={customStart}
              max={customEnd}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#df2d4d]"
            />
            <span className="text-xs text-slate-400">থেকে</span>
            <input
              type="date"
              value={customEnd}
              min={customStart}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#df2d4d]"
            />
            <button
              onClick={() => loadAnalytics("custom")}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
            >
              রিপোর্ট দেখুন
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <Calendar className="w-3.5 h-3.5" />
            <span>
              {new Date(data.startDate).toLocaleDateString("en-GB")} —{" "}
              {new Date(data.endDate).toLocaleDateString("en-GB")}
            </span>
            {lastRefreshed && (
              <span className="hidden sm:inline text-slate-400">
                · আপডেট {lastRefreshed.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tracking status */}
      <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white rounded-2xl p-5 shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-black uppercase tracking-wider text-slate-300">
                Pixel Tracking Status
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${statusInfo.className}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusInfo.dot} ${tracking.status === "active" ? "animate-pulse" : ""}`} />
                {statusInfo.label}
              </span>
            </div>
            <p className="text-sm font-bold mt-1 font-mono tracking-wide">
              ID: {tracking.pixelId || "সেট করা হয়নি"}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
              <Clock className="w-3 h-3" />
              সর্বশেষ ইভেন্ট: {formatDateTime(tracking.lastEventAt)} · গত ২৪ ঘণ্টায়{" "}
              {tracking.eventsLast24h.toLocaleString()} টি ইভেন্ট
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/admin/settings"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition-colors"
          >
            কনফিগার করুন
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
          <a
            href={`https://business.facebook.com/events_manager2/list/pixel/${tracking.pixelId || ""}/overview`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold transition-colors"
          >
            Events Manager
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {loading && !data.success ? (
        <div className="py-24 flex flex-col items-center justify-center text-slate-400 gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#df2d4d]" />
          <p className="text-xs font-semibold">পিক্সেল ডেটা লোড হচ্ছে...</p>
        </div>
      ) : (
        <>
          {/* KPI cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-bold uppercase tracking-wider">পেজ ভিউ</span>
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Eye className="w-5 h-5" />
                </div>
              </div>
              <h3 className="text-2xl sm:text-3xl font-black text-slate-900 mt-3">
                {summary.pageViews.toLocaleString()}
              </h3>
              <p className="text-[11px] text-slate-500 mt-1">মোট পেজ ভিউ (PageView)</p>
            </div>

            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-bold uppercase tracking-wider">ইউনিক ভিজিটর</span>
                <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
              </div>
              <h3 className="text-2xl sm:text-3xl font-black text-slate-900 mt-3">
                {summary.uniqueVisitors.toLocaleString()}
              </h3>
              <p className="text-[11px] text-slate-500 mt-1">
                {summary.sessions.toLocaleString()} টি সেশন
              </p>
            </div>

            <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-3xl p-5 shadow-lg shadow-emerald-600/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-100">
                  কনভার্সন (Purchase)
                </span>
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                  <ShoppingCart className="w-5 h-5" />
                </div>
              </div>
              <h3 className="text-2xl sm:text-3xl font-black mt-3">
                {summary.purchase.toLocaleString()}
              </h3>
              <p className="text-[11px] text-emerald-100 mt-1">
                কনভার্সন রেট {summary.conversionRate}%
              </p>
            </div>

            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-bold uppercase tracking-wider">বিক্রয় মূল্য</span>
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-[#df2d4d] flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
              </div>
              <h3 className="text-2xl sm:text-3xl font-black text-slate-900 mt-3">
                ৳{summary.purchaseValue.toLocaleString()}
              </h3>
              <p className="text-[11px] text-slate-500 mt-1">Meta Pixel থেকে ট্র্যাক করা অর্ডার</p>
            </div>
          </div>

          {/* Funnel + traffic sources */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    কনভার্সন ফানেল (Event Breakdown)
                  </h3>
                  <p className="text-xs text-slate-500">
                    ভিজিটর কোন ধাপ পর্যন্ত এগোচ্ছে তার সম্পূর্ণ চিত্র
                  </p>
                </div>
                <MousePointerClick className="w-5 h-5 text-slate-400" />
              </div>

              <div className="space-y-4">
                {funnel.map((step) => {
                  const Icon = step.icon;
                  const pct = Math.round((step.value / maxFunnel) * 100);
                  return (
                    <div key={step.label}>
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-2">
                          <Icon className="w-4 h-4 text-slate-500" />
                          <span className="text-xs font-bold text-slate-700">
                            {eventLabels[step.label]}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">{step.label}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-[10px] text-slate-400">
                            {summary.pageViews > 0
                              ? `${((step.value / summary.pageViews) * 100).toFixed(1)}% of views`
                              : "—"}
                          </span>
                          <span className="text-sm font-black text-slate-900">
                            {step.value.toLocaleString()}
                          </span>
                        </div>
                      </div>
                      <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${step.color} transition-all duration-500`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                {[
                  { label: "ViewContent", value: summary.viewContent },
                  { label: "AddToCart", value: summary.addToCart },
                  { label: "InitiateCheckout", value: summary.initiateCheckout },
                  { label: "Purchase", value: summary.purchase },
                ].map((item) => (
                  <div key={item.label} className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {item.label}
                    </p>
                    <p className="text-lg font-black text-slate-900 mt-0.5">
                      {item.value.toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">ট্রাফিক সোর্স</h3>
                  <p className="text-xs text-slate-500">কোথা থেকে ভিজিটর আসছে</p>
                </div>
                <Globe className="w-5 h-5 text-slate-400" />
              </div>

              {data.trafficSources.length > 0 ? (
                <div className="space-y-3">
                  {data.trafficSources.map((source) => (
                    <div
                      key={`${source.source}-${source.medium}`}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/70 border border-slate-100"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">{source.source}</p>
                        <p className="text-[10px] text-slate-400">{source.medium}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-black text-slate-900">
                          {source.visitors.toLocaleString()}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {source.pageViews.toLocaleString()} views
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-10 text-center text-xs text-slate-400">
                  এখনো কোনো ট্রাফিক ডেটা নেই।
                </div>
              )}
            </div>
          </div>

          {/* Top pages + recent events */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-slate-900 text-sm">জনপ্রিয় পেজ (Top Pages)</h3>
                <ExternalLink className="w-4 h-4 text-slate-400" />
              </div>
              {data.topPages.length > 0 ? (
                <div className="space-y-2">
                  {data.topPages.map((page) => (
                    <div
                      key={page.path}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl hover:bg-slate-50 border border-transparent hover:border-slate-100"
                    >
                      <span className="text-xs font-mono font-semibold text-slate-700 truncate">
                        {page.path}
                      </span>
                      <div className="flex items-center gap-3 shrink-0 text-right">
                        <span className="text-[10px] text-slate-400">
                          {page.visitors.toLocaleString()} ভিজিটর
                        </span>
                        <span className="text-xs font-black text-slate-900">
                          {page.pageViews.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-10 text-center text-xs text-slate-400">
                  এখনো কোনো পেজ ভিউ নেই।
                </div>
              )}
            </div>

            <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-slate-900 text-sm">সাম্প্রতিক ইভেন্ট</h3>
                <Activity className="w-4 h-4 text-slate-400" />
              </div>
              {data.recentEvents.length > 0 ? (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {data.recentEvents.map((event, index) => (
                    <div
                      key={`${event.createdAt}-${index}`}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/60 border border-slate-100"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800">
                          {eventLabels[event.eventName] || event.eventName}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono truncate">
                          {event.path} · {event.source}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        {event.value > 0 && (
                          <p className="text-xs font-black text-emerald-700">
                            ৳{event.value.toLocaleString()}
                          </p>
                        )}
                        <p className="text-[10px] text-slate-400">
                          {formatDateTime(event.createdAt)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-10 text-center text-xs text-slate-400">
                  এখনো কোনো ইভেন্ট রেকর্ড হয়নি। ওয়েবসাইটে ভিজিট করলে এখানে দেখা যাবে।
                </div>
              )}
            </div>
          </div>

          {/* Daily report */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  তারিখ অনুযায়ী রিপোর্ট (Date-wise Analytics)
                </h3>
                <p className="text-xs text-slate-500">
                  প্রতিদিনের পেজ ভিউ, ভিজিটর এবং কনভার্সন ইভেন্ট
                </p>
              </div>
              <button
                onClick={exportCsv}
                disabled={data.daily.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                CSV ডাউনলোড
              </button>
            </div>

            {data.daily.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4">তারিখ</th>
                      <th className="py-3 px-4">পেজ ভিউ</th>
                      <th className="py-3 px-4">ভিজিটর</th>
                      <th className="py-3 px-4">ViewContent</th>
                      <th className="py-3 px-4">AddToCart</th>
                      <th className="py-3 px-4">Checkout</th>
                      <th className="py-3 px-4">Purchase</th>
                      <th className="py-3 px-4">বিক্রয় (৳)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.daily.map((day) => (
                      <tr key={day.date} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-mono font-bold text-slate-800">
                          {day.date}
                        </td>
                        <td className="py-2.5 px-4 font-bold text-blue-700">
                          {day.pageViews.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-slate-700">
                          {day.visitors.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">{day.viewContent}</td>
                        <td className="py-2.5 px-4 text-slate-600">{day.addToCart}</td>
                        <td className="py-2.5 px-4 text-slate-600">{day.initiateCheckout}</td>
                        <td className="py-2.5 px-4 font-bold text-emerald-700">
                          {day.purchases}
                        </td>
                        <td className="py-2.5 px-4 font-black text-emerald-700">
                          ৳{day.purchaseValue.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-black text-slate-900 border-t-2 border-slate-200">
                    <tr>
                      <td className="py-3 px-4">মোট</td>
                      <td className="py-3 px-4">{summary.pageViews.toLocaleString()}</td>
                      <td className="py-3 px-4">{summary.uniqueVisitors.toLocaleString()}</td>
                      <td className="py-3 px-4">{summary.viewContent}</td>
                      <td className="py-3 px-4">{summary.addToCart}</td>
                      <td className="py-3 px-4">{summary.initiateCheckout}</td>
                      <td className="py-3 px-4">{summary.purchase}</td>
                      <td className="py-3 px-4">৳{summary.purchaseValue.toLocaleString()}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-slate-400">
                নির্বাচিত সময়ে কোনো ডেটা পাওয়া যায়নি।
              </div>
            )}
          </div>

          {/* Small assurance strip */}
          <div className="flex items-center gap-2 text-[11px] text-slate-500 bg-white border border-slate-200 rounded-2xl px-4 py-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              PageView, ViewContent, AddToCart, InitiateCheckout এবং Purchase ইভেন্ট
              স্বয়ংক্রিয়ভাবে ট্র্যাক হচ্ছে। SPA রুট পরিবর্তনেও ডুপ্লিকেট Pixel init প্রতিরোধ করা হয়েছে।
            </span>
          </div>
        </>
      )}
    </div>
  );
}
