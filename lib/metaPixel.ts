import { Product } from "@/types";

declare global {
  interface Window {
    fbq?: ((...args: any[]) => void) & {
      callMethod?: (...args: any[]) => void;
      queue?: any[];
      push?: (...args: any[]) => void;
      loaded?: boolean;
      version?: string;
    };
    _fbq?: any;
    __gaxinPixelState?: {
      pixelId: string;
      enabled: boolean;
      initializedIds: Set<string>;
    };
  }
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

export const setMetaPixelConfigState = (pixelId: string, enabled: boolean) => {
  const state = getPixelState();
  if (!state) return;
  state.pixelId = pixelId.trim();
  state.enabled = enabled;
  if (enabled && state.pixelId) {
    initMetaPixel(state.pixelId);
  }
};

export const initMetaPixel = (pixelId: string): boolean => {
  if (typeof window === "undefined") return false;
  const cleanId = (pixelId || "").trim();
  if (!cleanId) return false;

  const state = getPixelState()!;
  state.pixelId = cleanId;
  state.enabled = true;

  if (!window.fbq) {
    const n: any = function (...args: any[]) {
      if (n.callMethod) {
        n.callMethod(...args);
      } else {
        n.queue.push(args);
      }
    };
    if (!window._fbq) window._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
    window.fbq = n;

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

  if (!state.initializedIds.has(cleanId) && window.fbq) {
    window.fbq("init", cleanId);
    state.initializedIds.add(cleanId);
  }

  return true;
};

const canTrack = (): boolean => {
  if (typeof window === "undefined") return false;
  const state = getPixelState();
  return Boolean(state?.enabled && state?.pixelId && window.fbq);
};

export const trackPageView = () => {
  if (!canTrack()) return;
  window.fbq!("track", "PageView");
};

export const trackViewContent = (product: Product) => {
  if (!canTrack() || !product) return;
  window.fbq!("track", "ViewContent", {
    content_ids: [product._id],
    content_name: product.name,
    content_category: product.category,
    content_type: "product",
    value: Number(product.sellPrice) || 0,
    currency: "BDT",
  });
};

export const trackAddToCart = (product: Product, quantity: number = 1) => {
  if (!canTrack() || !product) return;
  const qty = Math.max(1, Number(quantity) || 1);
  window.fbq!("track", "AddToCart", {
    content_ids: [product._id],
    content_name: product.name,
    content_category: product.category,
    content_type: "product",
    value: (Number(product.sellPrice) || 0) * qty,
    currency: "BDT",
    num_items: qty,
  });
};

export const trackInitiateCheckout = (
  items: Array<{ product: Product; quantity: number }>,
  totalValue: number
) => {
  if (!canTrack() || !items || items.length === 0) return;
  window.fbq!("track", "InitiateCheckout", {
    content_ids: items.map((i) => i.product._id),
    content_type: "product",
    num_items: items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0),
    value: Number(totalValue) || 0,
    currency: "BDT",
  });
};

export const trackPurchase = (order: {
  orderId?: string;
  _id?: string;
  totalAmount?: number;
  items?: Array<{ product?: string; productId?: string; quantity?: number }>;
}) => {
  if (!canTrack() || !order) return;
  const orderKey = order.orderId || order._id || "";
  if (orderKey) {
    try {
      const storageKey = `gaxinmart_pixel_purchase_${orderKey}`;
      if (sessionStorage.getItem(storageKey)) {
        return; // Prevent duplicate Purchase events for the same order
      }
      sessionStorage.setItem(storageKey, "1");
    } catch {
      // ignore storage errors
    }
  }

  const contentIds = Array.isArray(order.items)
    ? order.items.map((i) => i.product || i.productId || "").filter(Boolean)
    : [];
  const numItems = Array.isArray(order.items)
    ? order.items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0)
    : 1;

  window.fbq!("track", "Purchase", {
    content_ids: contentIds,
    content_type: "product",
    num_items: numItems,
    value: Number(order.totalAmount) || 0,
    currency: "BDT",
    order_id: orderKey || undefined,
  });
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

  const initialized = initMetaPixel(cleanId);
  if (!initialized || !window.fbq) {
    return {
      ok: false,
      message: "ব্রাউজারে Meta Pixel লোড করা যায়নি (অ্যাড-ব্লকার চেক করুন)।",
      timestamp,
    };
  }

  if (eventName === "PageView") {
    window.fbq("track", "PageView");
  } else if (eventName === "ViewContent") {
    window.fbq("track", "ViewContent", {
      content_ids: ["test-product-01"],
      content_name: "GAXIN MART Test Product",
      content_type: "product",
      value: 990,
      currency: "BDT",
    });
  } else if (eventName === "AddToCart") {
    window.fbq("track", "AddToCart", {
      content_ids: ["test-product-01"],
      content_name: "GAXIN MART Test Product",
      content_type: "product",
      value: 990,
      currency: "BDT",
      num_items: 1,
    });
  } else if (eventName === "Purchase") {
    window.fbq("track", "Purchase", {
      content_ids: ["test-product-01"],
      content_type: "product",
      value: 990,
      currency: "BDT",
      num_items: 1,
    });
  }

  return {
    ok: true,
    message: `Pixel ID ${cleanId} এ "${eventName}" টেস্ট ইভেন্ট সফলভাবে পাঠানো হয়েছে!`,
    timestamp,
  };
};
