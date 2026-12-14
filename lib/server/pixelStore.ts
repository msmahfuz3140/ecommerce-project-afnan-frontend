import { promises as fs } from "fs";
import path from "path";
import type { NextRequest } from "next/server";

/**
 * Server-side helpers for the local Pixel analytics fallback.
 *
 * The deployed Express API is the primary store. This module keeps a local
 * copy so the admin dashboard also works on a standalone/local frontend.
 */

const LIVE_BACKEND_API = "https://ecommerce-project-afnan-backend.vercel.app/api";
const DATA_DIR = path.join(process.cwd(), ".data");
const EVENTS_FILE = path.join(DATA_DIR, "pixel-events.json");
const MAX_LOCAL_EVENTS = 5000;

export type PixelEventName =
  | "PageView"
  | "ViewContent"
  | "AddToCart"
  | "InitiateCheckout"
  | "Purchase";

export interface LocalPixelEvent {
  eventId: string;
  eventName: PixelEventName;
  pixelId: string;
  path: string;
  url: string;
  referrer: string;
  source: string;
  medium: string;
  visitorId: string;
  sessionId: string;
  value: number;
  currency: string;
  orderId: string;
  contentIds: string[];
  contentName: string;
  numItems: number;
  createdAt: string;
}

interface StoreShape {
  events: LocalPixelEvent[];
}

// Survive dev hot-reloads without re-reading the file on every request.
declare global {
  var __gaxinLocalPixelStore: StoreShape | undefined;
  var __gaxinLocalPixelWriteChain: Promise<void> | undefined;
}

export const getBackendApiBase = (): string =>
  (process.env.NEXT_PUBLIC_API_URL || LIVE_BACKEND_API).replace(/\/$/, "");

const getStore = (): StoreShape => {
  if (!global.__gaxinLocalPixelStore) {
    global.__gaxinLocalPixelStore = { events: [] };
  }
  return global.__gaxinLocalPixelStore;
};

let loadedFromDisk = false;

const loadOnce = async (): Promise<StoreShape> => {
  const store = getStore();
  if (loadedFromDisk) return store;
  loadedFromDisk = true;

  try {
    const raw = await fs.readFile(EVENTS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    const events = Array.isArray(parsed) ? parsed : parsed?.events;
    if (Array.isArray(events)) {
      store.events = events
        .filter(
          (e: unknown): e is LocalPixelEvent =>
            Boolean(e && typeof e === "object" && typeof (e as LocalPixelEvent).eventId === "string")
        )
        .slice(0, MAX_LOCAL_EVENTS);
    }
  } catch {
    // No local file yet.
  }
  return store;
};

const persist = async (store: StoreShape): Promise<void> => {
  // Vercel's filesystem is read-only and per-instance. Serialising the whole
  // event list on every tracking hit only burns CPU, so keep the events in
  // memory there and let the Express API be the durable store.
  if (process.env.VERCEL) return;

  const write = async () => {
    try {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(
        EVENTS_FILE,
        JSON.stringify({ events: store.events.slice(0, MAX_LOCAL_EVENTS) }),
        "utf8"
      );
    } catch {
      // Read-only filesystem (e.g. Vercel). Memory fallback still serves requests.
    }
  };

  const previous = global.__gaxinLocalPixelWriteChain || Promise.resolve();
  global.__gaxinLocalPixelWriteChain = previous.then(write, write);
  await global.__gaxinLocalPixelWriteChain;
};

export const appendLocalPixelEvent = async (event: LocalPixelEvent): Promise<boolean> => {
  const store = await loadOnce();
  if (store.events.some((e) => e.eventId === event.eventId)) return false;

  store.events.unshift(event);
  if (store.events.length > MAX_LOCAL_EVENTS) {
    store.events.length = MAX_LOCAL_EVENTS;
  }
  await persist(store);
  return true;
};

export const readLocalPixelEvents = async (): Promise<LocalPixelEvent[]> => {
  const store = await loadOnce();
  return store.events;
};

export const normalizeLocalPixelEvent = (body: unknown): LocalPixelEvent | null => {
  if (!body || typeof body !== "object") return null;
  const data = body as Record<string, unknown>;
  const eventName = String(data.eventName || "").trim() as PixelEventName;
  if (!["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"].includes(eventName)) {
    return null;
  }

  const visitorId = String(data.visitorId || "").trim().slice(0, 120);
  if (!visitorId) return null;

  const str = (value: unknown, max: number) =>
    typeof value === "string" ? value.slice(0, max) : "";

  return {
    eventId:
      str(data.eventId, 160) ||
      `${eventName}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    eventName,
    pixelId: str(data.pixelId, 40),
    path: str(data.path, 500) || "/",
    url: str(data.url, 1000),
    referrer: str(data.referrer, 1000),
    source: str(data.source, 120) || "Direct",
    medium: str(data.medium, 60) || "direct",
    visitorId,
    sessionId: str(data.sessionId, 120),
    value: Math.max(0, Number(data.value) || 0),
    currency: str(data.currency, 10) || "BDT",
    orderId: str(data.orderId, 120),
    contentIds: Array.isArray(data.contentIds)
      ? data.contentIds
          .slice(0, 50)
          .map((id: unknown) => String(id).slice(0, 120))
          .filter(Boolean)
      : [],
    contentName: str(data.contentName, 300),
    numItems: Math.max(0, Number(data.numItems) || 0),
    createdAt: new Date().toISOString(),
  };
};

/**
 * Validate an admin bearer token. The Express backend is the source of truth;
 * in local development the mock admin token format is accepted as a fallback.
 */
export const verifyAdminRequest = async (request: NextRequest): Promise<boolean> => {
  const authHeader = request.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;

  try {
    const res = await fetch(`${getBackendApiBase()}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.success !== false && data.admin) return true;
    }
    return false;
  } catch {
    // Backend unreachable: allow local mock admin tokens only outside production.
    if (
      process.env.NODE_ENV !== "production" &&
      (token.startsWith("gaxinmart_") || token.startsWith("auramart_"))
    ) {
      return true;
    }
    return false;
  }
};

const dayKey = (date: Date): string => {
  try {
    return date.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  } catch {
    return date.toISOString().slice(0, 10);
  }
};

export interface LocalDateRange {
  start: Date;
  end: Date;
  label: string;
}

export const parsePixelRange = (
  rangeRaw: string | null,
  startDateRaw: string | null,
  endDateRaw: string | null
): LocalDateRange => {
  const range = rangeRaw || "7days";
  const now = new Date();
  const end = new Date(now);

  if (range === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { start, end, label: "today" };
  }
  if (range === "30days") {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
    return { start, end, label: "30days" };
  }
  if (range === "all") {
    return { start: new Date(0), end, label: "all" };
  }
  if (range === "custom" && startDateRaw && endDateRaw) {
    const start = new Date(startDateRaw);
    const customEnd = new Date(endDateRaw);
    if (!isNaN(start.getTime()) && !isNaN(customEnd.getTime()) && start <= customEnd) {
      start.setHours(0, 0, 0, 0);
      customEnd.setHours(23, 59, 59, 999);
      return { start, end: customEnd, label: "custom" };
    }
  }

  const start = new Date(now);
  start.setDate(start.getDate() - 6);
  start.setHours(0, 0, 0, 0);
  return { start, end, label: "7days" };
};

export const computeLocalPixelAnalytics = (
  events: LocalPixelEvent[],
  range: LocalDateRange,
  pixelSettings: { pixelId: string; enabled: boolean; updatedAt?: string }
) => {
  const summary = {
    pageViews: 0,
    uniqueVisitors: 0,
    sessions: 0,
    viewContent: 0,
    addToCart: 0,
    initiateCheckout: 0,
    purchase: 0,
    purchaseValue: 0,
    eventsTotal: events.length,
    conversionRate: 0,
  };

  const visitors = new Set<string>();
  const sessions = new Set<string>();
  const dailyMap = new Map<
    string,
    {
      date: string;
      pageViews: number;
      visitors: Set<string>;
      viewContent: number;
      addToCart: number;
      initiateCheckout: number;
      purchases: number;
      purchaseValue: number;
    }
  >();
  const sourceMap = new Map<
    string,
    { source: string; medium: string; visitors: Set<string>; pageViews: number; purchases: number }
  >();
  const pageMap = new Map<string, { path: string; pageViews: number; visitors: Set<string> }>();

  for (const event of events) {
    const createdAt = new Date(event.createdAt);
    if (isNaN(createdAt.getTime())) continue;
    const visitorId = event.visitorId || "unknown";
    const sessionId = event.sessionId || `${visitorId}:${dayKey(createdAt)}`;
    const date = dayKey(createdAt);
    const source = event.source || "Direct";
    const medium = event.medium || "direct";
    const pathname = event.path || "/";

    visitors.add(visitorId);
    if (sessionId) sessions.add(sessionId);

    let daily = dailyMap.get(date);
    if (!daily) {
      daily = {
        date,
        pageViews: 0,
        visitors: new Set<string>(),
        viewContent: 0,
        addToCart: 0,
        initiateCheckout: 0,
        purchases: 0,
        purchaseValue: 0,
      };
      dailyMap.set(date, daily);
    }
    daily.visitors.add(visitorId);

    const sourceKey = `${source}::${medium}`;
    let sourceEntry = sourceMap.get(sourceKey);
    if (!sourceEntry) {
      sourceEntry = { source, medium, visitors: new Set<string>(), pageViews: 0, purchases: 0 };
      sourceMap.set(sourceKey, sourceEntry);
    }
    sourceEntry.visitors.add(visitorId);

    let pageEntry = pageMap.get(pathname);
    if (!pageEntry) {
      pageEntry = { path: pathname, pageViews: 0, visitors: new Set<string>() };
      pageMap.set(pathname, pageEntry);
    }
    pageEntry.visitors.add(visitorId);

    if (event.eventName === "PageView") {
      summary.pageViews += 1;
      daily.pageViews += 1;
      sourceEntry.pageViews += 1;
      pageEntry.pageViews += 1;
    } else if (event.eventName === "ViewContent") {
      summary.viewContent += 1;
      daily.viewContent += 1;
    } else if (event.eventName === "AddToCart") {
      summary.addToCart += 1;
      daily.addToCart += 1;
    } else if (event.eventName === "InitiateCheckout") {
      summary.initiateCheckout += 1;
      daily.initiateCheckout += 1;
    } else if (event.eventName === "Purchase") {
      const value = Number(event.value) || 0;
      summary.purchase += 1;
      summary.purchaseValue += value;
      daily.purchases += 1;
      daily.purchaseValue += value;
      sourceEntry.purchases += 1;
    }
  }

  summary.uniqueVisitors = visitors.size;
  summary.sessions = sessions.size;
  summary.purchaseValue = Number(summary.purchaseValue.toFixed(2));
  summary.conversionRate =
    summary.pageViews > 0
      ? Number(((summary.purchase / summary.pageViews) * 100).toFixed(2))
      : 0;

  const spanDays = Math.floor((range.end.getTime() - range.start.getTime()) / 86400000) + 1;
  if (range.label !== "all" && spanDays > 0 && spanDays <= 120) {
    for (let i = 0; i < spanDays; i += 1) {
      const d = new Date(range.start);
      d.setDate(d.getDate() + i);
      const key = dayKey(d);
      if (!dailyMap.has(key)) {
        dailyMap.set(key, {
          date: key,
          pageViews: 0,
          visitors: new Set<string>(),
          viewContent: 0,
          addToCart: 0,
          initiateCheckout: 0,
          purchases: 0,
          purchaseValue: 0,
        });
      }
    }
  }

  const now = Date.now();
  const allEventsSorted = events
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return {
    success: true,
    range: range.label,
    startDate: range.start.toISOString(),
    endDate: range.end.toISOString(),
    tracking: {
      pixelId: pixelSettings.pixelId,
      enabled: pixelSettings.enabled,
      updatedAt: pixelSettings.updatedAt || null,
      lastEventAt: allEventsSorted[0]?.createdAt || null,
      eventsLast24h: allEventsSorted.filter(
        (e) => new Date(e.createdAt).getTime() >= now - 24 * 60 * 60 * 1000
      ).length,
      status: pixelSettings.enabled ? (allEventsSorted.length > 0 ? "active" : "idle") : "disabled",
    },
    summary,
    daily: Array.from(dailyMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        date: d.date,
        pageViews: d.pageViews,
        visitors: d.visitors.size,
        viewContent: d.viewContent,
        addToCart: d.addToCart,
        initiateCheckout: d.initiateCheckout,
        purchases: d.purchases,
        purchaseValue: Number(d.purchaseValue.toFixed(2)),
      })),
    trafficSources: Array.from(sourceMap.values())
      .map((s) => ({
        source: s.source,
        medium: s.medium,
        visitors: s.visitors.size,
        pageViews: s.pageViews,
        purchases: s.purchases,
      }))
      .sort((a, b) => b.visitors - a.visitors || b.pageViews - a.pageViews)
      .slice(0, 12),
    topPages: Array.from(pageMap.values())
      .map((p) => ({ path: p.path, pageViews: p.pageViews, visitors: p.visitors.size }))
      .sort((a, b) => b.pageViews - a.pageViews)
      .slice(0, 12),
    recentEvents: allEventsSorted.slice(0, 30).map((e) => ({
      eventName: e.eventName,
      path: e.path || "/",
      source: e.source || "Direct",
      medium: e.medium || "direct",
      value: Number(e.value) || 0,
      orderId: e.orderId || "",
      visitorId: e.visitorId || "",
      createdAt: e.createdAt,
    })),
  };
};
