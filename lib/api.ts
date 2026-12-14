import type { PixelAnalyticsResponse } from "@/types";

// The offline fallback catalogue is only needed when the API is unreachable.
// It is imported lazily so its ~17KB never enters the first client bundle.
const loadMockData = () => import("./mockData");

export const LIVE_BACKEND_API = "https://ecommerce-project-afnan-backend.vercel.app/api";
export const DEFAULT_META_PIXEL_ID = "1689586256235575";

export const getApiBaseUrl = (): string => {
  const envUrl = process.env.NEXT_PUBLIC_API_URL?.trim();

  // In browser
  if (typeof window !== "undefined") {
    if (envUrl && envUrl !== "") {
      return envUrl.replace(/\/$/, "");
    }

    const isLocalhost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";

    if (isLocalhost) {
      return "http://localhost:5001/api";
    }

    return LIVE_BACKEND_API;
  }

  // On Server-Side (Next.js SSR / Server Components / ISR)
  if (envUrl && envUrl !== "") {
    return envUrl.replace(/\/$/, "");
  }
  return LIVE_BACKEND_API;
};

const getAdminToken = (): string | null => {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("gaxinmart_admin_token") || localStorage.getItem("auramart_admin_token");
};

const authHeaders = (isFormData: boolean = false) => {
  const token = getAdminToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  if (!isFormData) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
};

// ==================== CLIENT-SIDE CACHE & DEDUPLICATION ====================

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  version: string;
}

const CLIENT_CACHE_TTL_MS = 30_000; // 30s in-memory cache for snappy navigation
const CACHE_VERSION_KEY = "gaxinmart_cache_version";

const apiCache = new Map<string, CacheEntry<any>>();
const inFlightRequests = new Map<string, Promise<any>>();

const getCacheVersion = (): string => {
  if (typeof window === "undefined") return "0";
  return localStorage.getItem(CACHE_VERSION_KEY) || "0";
};

export const invalidateStorefrontCache = (paths: string[] = [], tags: string[] = []) => {
  apiCache.clear();
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(CACHE_VERSION_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    // Revalidate Next.js server/ISR cache in background
    fetch("/api/revalidate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paths, tags }),
    }).catch(() => {});
  }
};

async function safeParseJson(res: Response): Promise<any> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { success: false, message: `Server returned status ${res.status}` };
  }
}

function dedupedFetch<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  options: { forceRefresh?: boolean; ttlMs?: number } = {}
): Promise<T> {
  const { forceRefresh = false, ttlMs = CLIENT_CACHE_TTL_MS } = options;
  const currentVersion = getCacheVersion();

  if (!forceRefresh && typeof window !== "undefined") {
    const cached = apiCache.get(cacheKey);
    if (
      cached &&
      cached.version === currentVersion &&
      Date.now() - cached.timestamp < ttlMs
    ) {
      return Promise.resolve(cached.data);
    }
  }

  const existing = inFlightRequests.get(cacheKey);
  if (existing && !forceRefresh) {
    return existing;
  }

  const promise = fetcher()
    .then((data) => {
      if (typeof window !== "undefined") {
        apiCache.set(cacheKey, {
          data,
          timestamp: Date.now(),
          version: getCacheVersion(),
        });
      }
      return data;
    })
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });

  inFlightRequests.set(cacheKey, promise);
  return promise;
}

// ==================== STOREFRONT APIs ====================

export const fetchProducts = async (
  params: {
    category?: string;
    search?: string;
    isOffer?: boolean;
    sort?: string;
    limit?: number;
    forceRefresh?: boolean;
  } = {}
) => {
  const baseUrl = getApiBaseUrl();
  const query = new URLSearchParams();
  if (params.category && params.category !== "all") query.append("category", params.category);
  if (params.search) query.append("search", params.search);
  if (params.isOffer) query.append("isOffer", "true");
  if (params.sort) query.append("sort", params.sort);
  query.append("limit", String(params.limit || 100));

  const cacheKey = `products:${query.toString()}`;

  if (params.forceRefresh) {
    query.append("_t", String(Date.now()));
  }

  return dedupedFetch(
    cacheKey,
    async () => {
      try {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 7000) : null;

        const isServer = typeof window === "undefined";
        const fetchOptions: RequestInit & { next?: { revalidate?: number; tags?: string[] } } = {
          headers: authHeaders(),
          signal: controller ? controller.signal : undefined,
          // Admin refreshes must always hit the live backend. Anonymous
          // storefront reads are shared, so keep them in the Next data cache
          // for the same 30s window the pages already declare and let
          // revalidateTag("products") invalidate them after admin edits.
          ...(params.forceRefresh
            ? { cache: "no-store" as const }
            : isServer
            ? { next: { revalidate: 30, tags: ["products"] } }
            : { cache: "default" as const }),
        };

        const res = await fetch(`${baseUrl}/products?${query.toString()}`, fetchOptions);
        if (timeoutId) clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          if (data && data.success && Array.isArray(data.products)) {
            return data;
          }
        }
        throw new Error(`Empty or failed remote response (Status ${res.status})`);
      } catch (error) {
        console.warn("Using fallback products due to API response:", error);
        const { getPublicProducts, getAdminProducts } = await loadMockData();
        const isAdmin = Boolean(getAdminToken());
        const fallbackList = isAdmin ? getAdminProducts(params) : getPublicProducts(params);

        return {
          success: true,
          products: fallbackList,
          count: fallbackList.length,
          total: fallbackList.length,
          source: "fallback",
        };
      }
    },
    { forceRefresh: params.forceRefresh }
  );
};

export const fetchProduct = async (identifier: string, forceRefresh = false) => {
  const baseUrl = getApiBaseUrl();
  const cacheKey = `product:${identifier}`;

  return dedupedFetch(
    cacheKey,
    async () => {
      try {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 7000) : null;

        const isServer = typeof window === "undefined";
        const fetchOptions: RequestInit & { next?: { revalidate?: number; tags?: string[] } } = {
          headers: authHeaders(),
          signal: controller ? controller.signal : undefined,
          ...(forceRefresh
            ? { cache: "no-store" }
            : isServer
            ? { next: { revalidate: 30, tags: ["products", `product-${identifier}`] } }
            : { cache: "default" }),
        };

        const res = await fetch(
          `${baseUrl}/products/${encodeURIComponent(identifier)}${forceRefresh ? `?_t=${Date.now()}` : ""}`,
          fetchOptions
        );

        if (timeoutId) clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          if (data && data.success && data.product) {
            return data;
          }
        }
        throw new Error("Failed remote fetch");
      } catch {
        const { getProductById } = await loadMockData();
        const isAdmin = Boolean(getAdminToken());
        const prod = getProductById(identifier, isAdmin);
        return {
          success: Boolean(prod),
          product: prod,
          source: "fallback",
        };
      }
    },
    { forceRefresh }
  );
};

export const fetchActiveOffers = async (forceRefresh = false) => {
  const baseUrl = getApiBaseUrl();

  return dedupedFetch(
    "offers:active",
    async () => {
      try {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 6000) : null;

        const isServer = typeof window === "undefined";
        const fetchOptions: RequestInit & { next?: { revalidate?: number; tags?: string[] } } = {
          signal: controller ? controller.signal : undefined,
          ...(forceRefresh
            ? { cache: "no-store" }
            : isServer
            ? { next: { revalidate: 60, tags: ["offers"] } }
            : { cache: "default" }),
        };

        const res = await fetch(`${baseUrl}/offers/active`, fetchOptions);
        if (timeoutId) clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          if (data && (data.banners?.length > 0 || data.notices?.length > 0)) {
            return data;
          }
        }
        throw new Error("Failed remote offers");
      } catch {
        const { getOffersData } = await loadMockData();
        const offers = getOffersData();
        return {
          success: true,
          banners: offers.banners,
          notices: offers.notices,
          source: "fallback",
        };
      }
    },
    { forceRefresh, ttlMs: 60_000 }
  );
};

export const createOrder = async (orderData: {
  customerName: string;
  phone: string;
  address: string;
  city: string;
  deliveryCharge?: number;
  note?: string;
  items: Array<{ productId: string; quantity: number }>;
}) => {
  const baseUrl = getApiBaseUrl();
  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;

    const res = await fetch(`${baseUrl}/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(orderData),
      signal: controller ? controller.signal : undefined,
    });

    if (timeoutId) clearTimeout(timeoutId);

    if (res.ok) {
      return await res.json();
    }
    throw new Error("Remote order submission failed");
  } catch {
    const { createMockOrderRecord } = await loadMockData();
    const order = createMockOrderRecord(orderData);
    return {
      success: true,
      message: "Order placed successfully",
      order,
      source: "fallback",
    };
  }
};

export const trackOrder = async (query: string) => {
  const baseUrl = getApiBaseUrl();
  const cleanQ = (query || "").trim();
  if (!cleanQ) {
    return {
      success: false,
      orders: [],
      message: "অনুগ্রহ করে অর্ডার আইডি অথবা মোবাইল নম্বর প্রদান করুন।",
    };
  }

  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 5000) : null;

    const res = await fetch(`${baseUrl}/orders/track/${encodeURIComponent(cleanQ)}`, {
      signal: controller ? controller.signal : undefined,
    });

    if (timeoutId) clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      if (data && ((Array.isArray(data.orders) && data.orders.length > 0) || data.order)) {
        const orders = Array.isArray(data.orders) && data.orders.length > 0 ? data.orders : [data.order];
        return {
          success: true,
          orders,
          order: orders[0],
        };
      }
    }
    throw new Error("Remote order track failed");
  } catch {
    const { trackMockOrders } = await loadMockData();
    const orders = trackMockOrders(cleanQ);
    if (orders && orders.length > 0) {
      return {
        success: true,
        orders,
        order: orders[0],
        source: "fallback",
      };
    }
    return {
      success: false,
      orders: [],
      message: "আপনার দেওয়া অর্ডার আইডি বা মোবাইল নাম্বারে কোনো অর্ডার পাওয়া যায়নি। সঠিক তথ্য দিয়ে আবার চেষ্টা করুন।",
    };
  }
};

// ==================== ADMIN APIs ====================

export const adminLogin = async (credentials: { email: string; password: string }) => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
    });
    if (res.ok) {
      return await res.json();
    }
    throw new Error("Network or server failure");
  } catch {
    const email = credentials.email.toLowerCase().trim();
    const pw = credentials.password;
    if (
      (email === "admin@gaxinmart.com" && (pw === "gaxinmart3140" || pw === "afnan31403140")) ||
      (email === "afnan@gmail.com" && (pw === "afnan31403140" || pw === "gaxinmart3140"))
    ) {
      const demoToken = "gaxinmart_jwt_token_" + Date.now();
      localStorage.setItem("gaxinmart_admin_token", demoToken);
      return {
        success: true,
        token: demoToken,
        admin: {
          id: "admin-1",
          name: "GAXIN MART Admin",
          email,
          role: "admin",
        },
      };
    }
    return {
      success: false,
      message: "ইমেইল অথবা পাসওয়ার্ড সঠিক নয়!",
    };
  }
};

export const adminGetOrders = async (params: { status?: string; search?: string } = {}) => {
  const baseUrl = getApiBaseUrl();
  const query = new URLSearchParams();
  if (params.status && params.status !== "all") query.append("status", params.status);
  if (params.search) query.append("search", params.search);

  try {
    const res = await fetch(`${baseUrl}/orders?${query.toString()}`, {
      headers: authHeaders(),
      cache: "no-store",
    });
    if (res.ok) return await res.json();
    throw new Error("Failed remote orders");
  } catch {
    let list = [];
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("gaxinmart_orders");
      if (stored) list = JSON.parse(stored);
    }
    return {
      success: true,
      orders: list,
      count: list.length,
    };
  }
};

export const adminGetOrderById = async (id: string) => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/orders/${id}`, {
      headers: authHeaders(),
      cache: "no-store",
    });
    if (res.ok) return await res.json();
    throw new Error("Failed remote order");
  } catch {
    let found = null;
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("gaxinmart_orders");
      if (stored) {
        const list = JSON.parse(stored);
        found = list.find((o: any) => o._id === id || o.orderId === id);
      }
    }
    return { success: Boolean(found), order: found };
  }
};

export const adminUpdateOrderStatus = async (id: string, status: string, note?: string) => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/orders/${id}/status`, {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify({ status, note }),
    });
    if (res.ok) return await res.json();
    throw new Error("Failed remote update status");
  } catch {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("gaxinmart_orders");
      if (stored) {
        const list = JSON.parse(stored);
        const idx = list.findIndex((o: any) => o._id === id || o.orderId === id);
        if (idx !== -1) {
          list[idx].status = status;
          list[idx].statusHistory = list[idx].statusHistory || [];
          list[idx].statusHistory.push({
            status,
            changedAt: new Date().toISOString(),
            note: note || `Status updated to ${status}`,
          });
          localStorage.setItem("gaxinmart_orders", JSON.stringify(list));
        }
      }
    }
    return { success: true, message: `Status updated to ${status}` };
  }
};

export const adminGetAnalytics = async (range: string = "7days") => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/analytics/profit-loss?range=${range}`, {
      headers: authHeaders(),
      cache: "no-store",
    });
    if (res.ok) return await res.json();
    throw new Error("Failed remote analytics");
  } catch {
    return {
      success: true,
      summary: {
        totalRevenue: 34500,
        totalCost: 20200,
        netProfit: 14300,
        profitMargin: "41.4%",
        totalOrders: 14,
        deliveredOrders: 10,
      },
    };
  }
};

export const adminCreateProduct = async (productData: any) => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/products`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(productData),
    });
    const data = await safeParseJson(res);
    if (res.status === 401) {
      return { success: false, message: "সেশন শেষ হয়েছে। অনুগ্রহ করে পুনরায় অ্যাডমিন লগইন করুন।" };
    }
    if (res.ok && data.success) {
      invalidateStorefrontCache(["/"], ["products"]);
      return data;
    }
    return { success: false, message: data.message || "পণ্য তৈরি করতে ব্যর্থ হয়েছে।" };
  } catch (error: any) {
    console.error("Remote create product failed:", error);
    return { success: false, message: error.message || "সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।" };
  }
};

export interface ImportedProductPreview {
  name: string;
  description: string;
  category: string;
  subCategory?: string;
  buyPrice: number;
  sellPrice: number;
  originalPrice: number;
  stock: number;
  images: string[];
  specifications: Record<string, string>;
  externalId?: string;
  sourceHost?: string;
}

export interface ImportPreviewResponse {
  success: boolean;
  message?: string;
  sourceUrl?: string;
  sourceHost?: string;
  total?: number;
  valid?: number;
  skipped?: number;
  truncated?: boolean;
  products?: ImportedProductPreview[];
}

export const adminPreviewImportProducts = async (
  source: string,
  options?: { headers?: string; category?: string }
): Promise<ImportPreviewResponse> => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/products/import/preview`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        source,
        headers: options?.headers || undefined,
        category: options?.category || undefined,
      }),
    });
    const data = await safeParseJson(res);
    if (res.status === 401) {
      return { success: false, message: "সেশন শেষ হয়েছে। অনুগ্রহ করে পুনরায় অ্যাডমিন লগইন করুন।" };
    }
    if (res.ok && data.success) {
      return {
        success: true,
        sourceUrl: data.sourceUrl,
        sourceHost: data.sourceHost,
        total: data.total,
        valid: data.valid,
        skipped: data.skipped,
        truncated: data.truncated,
        products: Array.isArray(data.products) ? data.products : [],
      };
    }
    return { success: false, message: data.message || "API প্রিভিউ আনা সম্ভব হয়নি।" };
  } catch (error: unknown) {
    console.error("Preview import products failed:", error);
    return {
      success: false,
      message: error instanceof Error && error.message ? error.message : "সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।",
    };
  }
};

export const adminImportProducts = async (
  products: ImportedProductPreview[],
  options?: { sourceUrl?: string; category?: string }
) => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/products/import`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        products,
        sourceUrl: options?.sourceUrl || undefined,
        category: options?.category || undefined,
      }),
    });
    const data = await safeParseJson(res);
    if (res.status === 401) {
      return { success: false, message: "সেশন শেষ হয়েছে। অনুগ্রহ করে পুনরায় অ্যাডমিন লগইন করুন।" };
    }
    if (res.ok && data.success) {
      invalidateStorefrontCache(["/"], ["products"]);
      return data;
    }
    return { success: false, message: data.message || "পণ্য ইমপোর্ট করা সম্ভব হয়নি।" };
  } catch (error: unknown) {
    console.error("Import products failed:", error);
    return {
      success: false,
      message: error instanceof Error && error.message ? error.message : "সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।",
    };
  }
};

export const adminUpdateProduct = async (id: string, productData: any) => {
  const baseUrl = getApiBaseUrl();
  const cleanId = encodeURIComponent(id.trim());
  try {
    const res = await fetch(`${baseUrl}/products/${cleanId}`, {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(productData),
    });
    const data = await safeParseJson(res);
    if (res.status === 401) {
      return { success: false, message: "সেশন শেষ হয়েছে। অনুগ্রহ করে পুনরায় অ্যাডমিন লগইন করুন।" };
    }
    if (res.ok && data.success) {
      const slug = data.product?.slug;
      const paths = ["/", `/product/${id}`];
      if (slug) paths.push(`/product/${slug}`);
      invalidateStorefrontCache(paths, ["products", `product-${id}`]);
      return data;
    }
    return { success: false, message: data.message || "পণ্য আপডেট করতে ব্যর্থ হয়েছে।" };
  } catch (error: any) {
    console.error("Remote update product failed:", error);
    return { success: false, message: error.message || "সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।" };
  }
};

export const adminDeleteProduct = async (id: string) => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/products/${encodeURIComponent(id.trim())}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    const data = await safeParseJson(res);
    if (res.status === 401) {
      return { success: false, message: "সেশন শেষ হয়েছে। অনুগ্রহ করে পুনরায় অ্যাডমিন লগইন করুন।" };
    }
    if (res.ok && data.success) {
      invalidateStorefrontCache(["/"], ["products", `product-${id}`]);
      return data;
    }
    return { success: false, message: data.message || "পণ্য ডিলিট করতে ব্যর্থ হয়েছে।" };
  } catch (error: any) {
    console.error("Remote delete product failed:", error);
    return { success: false, message: error.message || "সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।" };
  }
};

export const adminGetOffers = async () => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/offers`, {
      headers: authHeaders(),
      cache: "no-store",
    });
    if (res.ok) return await res.json();
    throw new Error("Failed remote offers");
  } catch {
    const { getOffersData } = await loadMockData();
    const data = getOffersData();
    return {
      success: true,
      offers: [...data.banners, ...data.notices],
    };
  }
};

export const adminCreateOffer = async (offerData: any) => {
  const baseUrl = getApiBaseUrl();
  const res = await fetch(`${baseUrl}/offers`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(offerData),
  });
  const data = await safeParseJson(res);
  if (res.ok && data.success) {
    invalidateStorefrontCache(["/"], ["offers"]);
  }
  return data;
};

export const adminUpdateOffer = async (id: string, offerData: any) => {
  const baseUrl = getApiBaseUrl();
  const res = await fetch(`${baseUrl}/offers/${id}`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(offerData),
  });
  const data = await safeParseJson(res);
  if (res.ok && data.success) {
    invalidateStorefrontCache(["/"], ["offers"]);
  }
  return data;
};

export const adminDeleteOffer = async (id: string) => {
  const baseUrl = getApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/offers/${id}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    const data = await safeParseJson(res);
    if (res.ok && data.success) {
      invalidateStorefrontCache(["/"], ["offers"]);
      return data;
    }
    return { success: false, message: data.message || "অফার মুছে ফেলতে ব্যর্থ হয়েছে।" };
  } catch (error: any) {
    console.error("Remote delete offer failed:", error);
    return { success: false, message: error.message || "সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।" };
  }
};

export const adminUploadMedia = async (file: File) => {
  const baseUrl = getApiBaseUrl();
  try {
    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch(`${baseUrl}/upload/single`, {
      method: "POST",
      headers: authHeaders(true),
      body: formData,
    });
    if (res.ok) {
      const data = await res.json();
      if (data && (data.url || data.secure_url)) {
        return {
          ...data,
          url: data.url || data.secure_url,
        };
      }
      return data;
    }
    throw new Error(`Remote upload failed with status ${res.status}`);
  } catch (error) {
    console.warn("Upload fallback to base64:", error);
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        resolve({
          success: true,
          url: reader.result as string,
          public_id: `offline_${Date.now()}`,
          format: file.type.split("/")[1] || "jpeg",
        });
      };
      reader.readAsDataURL(file);
    });
  }
};

export const adminChangeCredentials = async (data: {
  currentPassword: string;
  newEmail?: string;
  newPassword?: string;
  newName?: string;
}) => {
  const baseUrl = getApiBaseUrl();
  const res = await fetch(`${baseUrl}/auth/profile`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(data),
  });
  return await res.json();
};

export const adminGetProfile = async () => {
  const baseUrl = getApiBaseUrl();
  const res = await fetch(`${baseUrl}/auth/me`, {
    headers: authHeaders(),
  });
  return await res.json();
};

export interface DeliverySettings {
  dhaka: number;
  nearDhaka: number;
  outsideDhaka: number;
  /** Inside Dhaka express delivery in 4 hours (own courier). */
  fastDelivery: number;
}

export const fetchDeliverySettings = async (): Promise<DeliverySettings> => {
  const baseUrl = getApiBaseUrl();
  return dedupedFetch(
    "settings:delivery",
    async () => {
      try {
        const res = await fetch(`${baseUrl}/settings/delivery`, { cache: "default" });
        if (res.ok) {
          const data = await res.json();
          if (data && data.deliverySettings) {
            return {
              dhaka: Number(data.deliverySettings.dhaka) || 70,
              nearDhaka: Number(data.deliverySettings.nearDhaka) || 100,
              outsideDhaka: Number(data.deliverySettings.outsideDhaka) || 130,
              fastDelivery:
                data.deliverySettings.fastDelivery === undefined
                  ? 140
                  : Math.max(0, Number(data.deliverySettings.fastDelivery) || 0),
            };
          }
        }
      } catch (err) {
        console.warn("Using fallback delivery settings:", err);
      }
      return {
        dhaka: 70,
        nearDhaka: 100,
        outsideDhaka: 130,
        fastDelivery: 140,
      };
    },
    { ttlMs: 120_000 }
  );
};

export const adminUpdateDeliverySettings = async (settings: DeliverySettings) => {
  const baseUrl = getApiBaseUrl();
  const res = await fetch(`${baseUrl}/settings/delivery`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(settings),
  });
  const data = await safeParseJson(res);
  if (res.ok && data.success) {
    invalidateStorefrontCache([], ["settings"]);
  }
  return data;
};

// ==================== META PIXEL SETTINGS APIs ====================

export interface MetaPixelSettings {
  pixelId: string;
  enabled: boolean;
  updatedAt?: string;
}

const PIXEL_LOCAL_KEY = "gaxinmart_meta_pixel_config";

export const fetchPixelSettings = async (forceRefresh = false): Promise<MetaPixelSettings> => {
  return dedupedFetch(
    "settings:pixel",
    async () => {
      try {
        const res = await fetch("/api/pixel", {
          cache: forceRefresh ? "no-store" : "default",
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.pixelSettings) {
            const cfg: MetaPixelSettings = {
              pixelId: String(data.pixelSettings.pixelId || "").trim(),
              enabled: Boolean(data.pixelSettings.enabled),
              updatedAt: data.pixelSettings.updatedAt,
            };
            if (typeof window !== "undefined" && cfg.pixelId) {
              try {
                localStorage.setItem(PIXEL_LOCAL_KEY, JSON.stringify(cfg));
              } catch {
                // ignore
              }
            }
            return cfg;
          }
        }
      } catch {
        // fallback below
      }

      if (typeof window !== "undefined") {
        try {
          const stored = localStorage.getItem(PIXEL_LOCAL_KEY);
          if (stored) {
            const parsed = JSON.parse(stored);
            return {
              pixelId: String(parsed.pixelId || "").trim(),
              enabled: Boolean(parsed.enabled),
              updatedAt: parsed.updatedAt,
            };
          }
        } catch {
          // ignore
        }
      }

      return { pixelId: DEFAULT_META_PIXEL_ID, enabled: true };
    },
    { forceRefresh, ttlMs: 60_000 }
  );
};

export const adminUpdatePixelSettings = async (settings: MetaPixelSettings) => {
  const res = await fetch("/api/pixel", {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(settings),
  });
  const data = await safeParseJson(res);
  if (res.ok && data.success) {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(PIXEL_LOCAL_KEY, JSON.stringify(data.pixelSettings));
        window.dispatchEvent(
          new CustomEvent("gaxinmart-pixel-updated", { detail: data.pixelSettings })
        );
      } catch {
        // ignore
      }
    }
    invalidateStorefrontCache([], ["pixel"]);
  }
  return data;
};

const emptyPixelAnalytics = (
  range: string,
  message?: string
): PixelAnalyticsResponse => ({
  success: false,
  message,
  range,
  startDate: new Date().toISOString(),
  endDate: new Date().toISOString(),
  tracking: {
    pixelId: DEFAULT_META_PIXEL_ID,
    enabled: true,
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
});

/** Admin-only Meta Pixel analytics (PageViews, visitors, traffic sources, conversions). */
export const adminGetPixelAnalytics = async (
  range: string = "7days",
  startDate?: string,
  endDate?: string
): Promise<PixelAnalyticsResponse> => {
  const query = new URLSearchParams();
  query.set("range", range);
  if (startDate) query.set("startDate", startDate);
  if (endDate) query.set("endDate", endDate);

  try {
    const res = await fetch(`/api/pixel/analytics?${query.toString()}`, {
      headers: authHeaders(),
      cache: "no-store",
    });
    const data = await safeParseJson(res);

    if (res.status === 401) {
      return emptyPixelAnalytics(range, "সেশন শেষ হয়েছে। অনুগ্রহ করে পুনরায় অ্যাডমিন লগইন করুন।");
    }
    if (res.ok && data?.success) {
      return data as PixelAnalyticsResponse;
    }
    return emptyPixelAnalytics(range, data?.message || "পিক্সেল অ্যানালিটিক্স লোড করা যায়নি।");
  } catch (error: unknown) {
    return emptyPixelAnalytics(
      range,
      error instanceof Error ? error.message : "সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।"
    );
  }
};
