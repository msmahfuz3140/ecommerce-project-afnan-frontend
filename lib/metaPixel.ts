import { Product } from "@/types";

declare global {
  interface Window {
    fbq?: ((...args: unknown[]) => void) & {
      callMethod?: (...args: unknown[]) => void;
      queue?: unknown[][];
      push?: (...args: unknown[]) => void;
      loaded?: boolean;
      version?: string;
    };
    _fbq?: unknown;
    __gaxinPixelState?: {
      pixelId: string;
      enabled: boolean;
      initializedIds: Set<string>;
    };
  }
}

/** Pixel ID supplied for GAXIN MART. Admin can override it from the dashboard. */
export const DEFAULT_META_PIXEL_ID = "1689586256235575";
const VISITOR_STORAGE_KEY = "gaxinmart_visitor_id";
const SESSION_STORAGE_KEY = "gaxinmart_session_id";
const PURCHASE_STORAGE_PREFIX = "gaxinmart_pixel_purchase_";

type PixelEventName =
  | "PageView"
  | "ViewContent"
  | "AddToCart"
  | "InitiateCheckout"
  | "Purchase";

interface PixelEventPayload {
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
  value?: number;
  currency?: string;
  orderId?: string;
  contentIds?: string[];
  contentName?: string;
  numItems?: number;
}

const getPixelState = () => {
  if (typeof window === "undefined") return null;
  if (!window.__gaxinPixelState) {
    window.__gaxinPixelState = {
      pixelId: "",
      enabled: false,
      initializedIds: new Set<string>(),
    };
  }
  return window.__gaxinPixelState;
};

const randomId = (): string => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
};

export const getVisitorId = (): string => {
  if (typeof window === "undefined") return "";
  try {
    const existing = localStorage.getItem(VISITOR_STORAGE_KEY);
    if (existing) return existing;
    const created = `v_${randomId()}`;
    localStorage.setItem(VISITOR_STORAGE_KEY, created);
    return created;
  } catch {
    return `v_${randomId()}`;
  }
};

export const getSessionId = (): string => {
  if (typeof window === "undefined") return "";
  try {
    const existing = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing) return existing;
    const created = `s_${randomId()}`;
    sessionStorage.setItem(SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    return `s_${randomId()}`;
  }
};

export const getTrafficSource = (): { source: string; medium: string } => {
  if (typeof window === "undefined") return { source: "Direct", medium: "direct" };

  const params = new URLSearchParams(window.location.search);
  const utmSource = params.get("utm_source")?.trim();
  const utmMedium = params.get("utm_medium")?.trim();

  if (utmSource) {
    return {
      source: utmSource.slice(0, 120),
      medium: (utmMedium || "campaign").slice(0, 60),
    };
  }
  if (params.get("fbclid")) return { source: "Facebook", medium: "paid_social" };
  if (params.get("gclid")) return { source: "Google", medium: "cpc" };
  if (params.get("ttclid")) return { source: "TikTok", medium: "paid_social" };

  const referrer = document.referrer;
  if (!referrer) return { source: "Direct", medium: "direct" };

  try {
    const refUrl = new URL(referrer);
    if (refUrl.hostname === window.location.hostname) {
      return { source: "Direct", medium: "direct" };
    }

    const host = refUrl.hostname.replace(/^www\./, "");
    if (/(^|\.)google\./.test(host)) return { source: "Google", medium: "organic" };
    if (/(^|\.)bing\./.test(host)) return { source: "Bing", medium: "organic" };
    if (/(^|\.)yahoo\./.test(host)) return { source: "Yahoo", medium: "organic" };
    if (/(^|\.)facebook\.|(^|\.)fb\./.test(host)) return { source: "Facebook", medium: "social" };
    if (/(^|\.)instagram\./.test(host)) return { source: "Instagram", medium: "social" };
    if (/(^|\.)tiktok\./.test(host)) return { source: "TikTok", medium: "social" };
    if (/(^|\.)youtube\./.test(host)) return { source: "YouTube", medium: "social" };
    if (/(^|\.)linkedin\./.test(host)) return { source: "LinkedIn", medium: "social" };

    return { source: host.slice(0, 120) || "Referral", medium: "referral" };
  } catch {
    return { source: "Referral", medium: "referral" };
  }
};

// Prevent duplicate companion analytics POSTs in the same page session.
const sentEventIds = new Set<string>();

const sendAnalyticsEvent = (payload: PixelEventPayload) => {
  if (typeof window === "undefined") return;
  if (sentEventIds.has(payload.eventId)) return;
  sentEventIds.add(payload.eventId);
  if (sentEventIds.size > 500) {
    const first = sentEventIds.values().next().value;
    if (first) sentEventIds.delete(first);
  }

  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/pixel/events", blob)) return;
    }

    fetch("/api/pixel/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
      cache: "no-store",
    }).catch(() => {
      // Analytics must never break the storefront.
    });
  } catch {
    // ignore
  }
};

const buildBasePayload = (eventName: PixelEventName, eventId: string): PixelEventPayload | null => {
  if (typeof window === "undefined") return null;
  const state = getPixelState();
  if (!state?.enabled || !state.pixelId) return null;

  const { source, medium } = getTrafficSource();
  return {
    eventId,
    eventName,
    pixelId: state.pixelId,
    path: window.location.pathname || "/",
    url: window.location.href.slice(0, 1000),
    referrer: (document.referrer || "").slice(0, 1000),
    source,
    medium,
    visitorId: getVisitorId(),
    sessionId: getSessionId(),
    currency: "BDT",
  };
};

const ensureFbqScript = (): boolean => {
  if (typeof window === "undefined") return false;

  if (!window.fbq) {
    const n: NonNullable<Window["fbq"]> = function (...args: unknown[]) {
      if (n.callMethod) {
        n.callMethod(...args);
      } else {
        (n.queue || []).push(args);
      }
    };
    if (!window._fbq) window._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
    window.fbq = n;
  }

  if (!document.getElementById("meta-pixel-script")) {
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    script.id = "meta-pixel-script";
    const firstScript = document.getElementsByTagName("script")[0];
    if (firstScript?.parentNode) {
      firstScript.parentNode.insertBefore(script, firstScript);
    } else {
      document.head.appendChild(script);
    }
  }

  return Boolean(window.fbq);
};

const initializePixelId = (pixelId: string): boolean => {
  const cleanId = (pixelId || "").trim();
  if (!cleanId) return false;
  if (!ensureFbqScript()) return false;

  const state = getPixelState()!;
  if (!state.initializedIds.has(cleanId)) {
    window.fbq!("init", cleanId);
    state.initializedIds.add(cleanId);
  }
  return true;
};

export const setMetaPixelConfigState = (pixelId: string, enabled: boolean) => {
  const state = getPixelState();
  if (!state) return;
  state.pixelId = (pixelId || "").trim();
  state.enabled = enabled;
  if (enabled && state.pixelId) {
    initializePixelId(state.pixelId);
  }
};

export const initMetaPixel = (pixelId: string): boolean => {
  if (typeof window === "undefined") return false;
  const cleanId = (pixelId || "").trim();
  if (!cleanId) return false;

  const state = getPixelState()!;
  state.pixelId = cleanId;
  state.enabled = true;

  return initializePixelId(cleanId);
};

export const isMetaPixelEnabled = (): boolean => {
  const state = getPixelState();
  return Boolean(state?.enabled && state?.pixelId);
};

const canTrack = (): boolean => {
  if (typeof window === "undefined") return false;
  const state = getPixelState();
  return Boolean(state?.enabled && state?.pixelId && window.fbq);
};

let lastPageView = { key: "", at: 0 };

export const trackPageView = (force = false) => {
  if (typeof window === "undefined") return;
  const key = `${window.location.pathname}${window.location.search}`;
  const now = Date.now();

  // Guard against StrictMode / duplicate provider effects.
  if (!force && key === lastPageView.key && now - lastPageView.at < 2000) return;
  lastPageView = { key, at: now };

  if (!canTrack()) return;
  const eventId = `PageView_${randomId()}`;
  window.fbq!("track", "PageView", {}, { eventID: eventId });

  const payload = buildBasePayload("PageView", eventId);
  if (payload) sendAnalyticsEvent(payload);
};

export const trackViewContent = (product: Product) => {
  if (!canTrack() || !product) return;
  const eventId = `ViewContent_${product._id}_${randomId()}`;
  const params = {
    content_ids: [product._id],
    content_name: product.name,
    content_category: product.category,
    content_type: "product",
    value: Number(product.sellPrice) || 0,
    currency: "BDT",
  };
  window.fbq!("track", "ViewContent", params, { eventID: eventId });

  const payload = buildBasePayload("ViewContent", eventId);
  if (payload) {
    sendAnalyticsEvent({
      ...payload,
      value: params.value,
      contentIds: params.content_ids,
      contentName: params.content_name,
      numItems: 1,
    });
  }
};

export const trackAddToCart = (product: Product, quantity: number = 1) => {
  if (!canTrack() || !product) return;
  const qty = Math.max(1, Number(quantity) || 1);
  const eventId = `AddToCart_${product._id}_${randomId()}`;
  const value = (Number(product.sellPrice) || 0) * qty;
  const params = {
    content_ids: [product._id],
    content_name: product.name,
    content_category: product.category,
    content_type: "product",
    value,
    currency: "BDT",
    num_items: qty,
  };
  window.fbq!("track", "AddToCart", params, { eventID: eventId });

  const payload = buildBasePayload("AddToCart", eventId);
  if (payload) {
    sendAnalyticsEvent({
      ...payload,
      value,
      contentIds: params.content_ids,
      contentName: params.content_name,
      numItems: qty,
    });
  }
};

export const trackInitiateCheckout = (
  items: Array<{ product: Product; quantity: number }>,
  totalValue: number
) => {
  if (!canTrack() || !items || items.length === 0) return;
  const eventId = `InitiateCheckout_${randomId()}`;
  const numItems = items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);
  const params = {
    content_ids: items.map((i) => i.product._id),
    content_type: "product",
    num_items: numItems,
    value: Number(totalValue) || 0,
    currency: "BDT",
  };
  window.fbq!("track", "InitiateCheckout", params, { eventID: eventId });

  const payload = buildBasePayload("InitiateCheckout", eventId);
  if (payload) {
    sendAnalyticsEvent({
      ...payload,
      value: params.value,
      contentIds: params.content_ids,
      numItems,
    });
  }
};

export const trackPurchase = (order: {
  orderId?: string;
  _id?: string;
  totalAmount?: number;
  items?: Array<{ product?: string; productId?: string; quantity?: number; name?: string }>;
}) => {
  if (!canTrack() || !order) return;
  const orderKey = order.orderId || order._id || "";
  const eventId = orderKey ? `Purchase_${orderKey}` : `Purchase_${randomId()}`;

  if (orderKey) {
    try {
      const storageKey = `${PURCHASE_STORAGE_PREFIX}${orderKey}`;
      if (sessionStorage.getItem(storageKey) || sentEventIds.has(eventId)) {
        return; // Prevent duplicate Purchase events for the same order
      }
      sessionStorage.setItem(storageKey, "1");
    } catch {
      if (sentEventIds.has(eventId)) return;
    }
  }

  const contentIds = Array.isArray(order.items)
    ? order.items.map((i) => i.product || i.productId || "").filter(Boolean)
    : [];
  const numItems = Array.isArray(order.items)
    ? order.items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0)
    : 1;
  const value = Number(order.totalAmount) || 0;

  window.fbq!("track", "Purchase", {
    content_ids: contentIds,
    content_type: "product",
    num_items: numItems,
    value,
    currency: "BDT",
    order_id: orderKey || undefined,
  }, { eventID: eventId });

  const payload = buildBasePayload("Purchase", eventId);
  if (payload) {
    sendAnalyticsEvent({
      ...payload,
      value,
      orderId: orderKey,
      contentIds,
      contentName: order.items?.[0]?.name || "",
      numItems,
    });
  }
};

export const sendTestPixelEvent = (
  pixelId: string,
  eventName: "PageView" | "ViewContent" | "AddToCart" | "Purchase" = "PageView"
): { ok: boolean; message: string; timestamp: string } => {
  const timestamp = new Date().toLocaleTimeString();
  const cleanId = (pixelId || "").trim();
  if (!cleanId || !/^\d{5,25}$/.test(cleanId)) {
    return {
      ok: false,
      message: "বৈধ Meta Pixel ID প্রদান করুন।",
      timestamp,
    };
  }

  if (!initializePixelId(cleanId) || !window.fbq) {
    return {
      ok: false,
      message: "ব্রাউজারে Meta Pixel লোড করা যায়নি (অ্যাড-ব্লকার চেক করুন)।",
      timestamp,
    };
  }

  const eventId = `Test_${eventName}_${randomId()}`;

  if (eventName === "PageView") {
    window.fbq("track", "PageView");
  } else if (eventName === "ViewContent") {
    window.fbq("track", "ViewContent", {
      content_ids: ["test-product-01"],
      content_name: "GAXIN MART Test Product",
      content_type: "product",
      value: 990,
      currency: "BDT",
    }, { eventID: eventId });
  } else if (eventName === "AddToCart") {
    window.fbq("track", "AddToCart", {
      content_ids: ["test-product-01"],
      content_name: "GAXIN MART Test Product",
      content_type: "product",
      value: 990,
      currency: "BDT",
      num_items: 1,
    }, { eventID: eventId });
  } else if (eventName === "Purchase") {
    window.fbq("track", "Purchase", {
      content_ids: ["test-product-01"],
      content_type: "product",
      value: 990,
      currency: "BDT",
      num_items: 1,
    }, { eventID: eventId });
  }

  return {
    ok: true,
    message: `Pixel ID ${cleanId} এ "${eventName}" টেস্ট ইভেন্ট সফলভাবে পাঠানো হয়েছে!`,
    timestamp,
  };
};
