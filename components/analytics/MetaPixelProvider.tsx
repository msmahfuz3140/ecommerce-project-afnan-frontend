"use client";

import React, { useEffect, useRef, Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { fetchPixelSettings } from "@/lib/api";
import { setMetaPixelConfigState, trackPageView } from "@/lib/metaPixel";

function MetaPixelTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const configLoaded = useRef(false);
  const lastTrackedUrl = useRef("");
  const activeConfig = useRef<{ pixelId: string; enabled: boolean }>({ pixelId: "", enabled: false });

  const currentUrl = `${pathname || "/"}?${searchParams?.toString() || ""}`;

  // Load the admin-managed configuration once, then initialise the Pixel.
  useEffect(() => {
    let mounted = true;

    const trackCurrentPage = (force = false) => {
      const url = `${window.location.pathname}?${window.location.search.replace(/^\?/, "")}`;
      if (!force && lastTrackedUrl.current === url) return;
      lastTrackedUrl.current = url;
      trackPageView(true);
    };

    const loadAndInit = async () => {
      const cfg = await fetchPixelSettings();
      if (!mounted) return;

      setMetaPixelConfigState(cfg.pixelId, cfg.enabled);
      activeConfig.current = { pixelId: cfg.pixelId, enabled: cfg.enabled };
      configLoaded.current = true;

      if (cfg.enabled && cfg.pixelId) {
        trackCurrentPage();
      }
    };

    loadAndInit();

    const handlePixelUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail) return;

      const nextId = String(detail.pixelId || "").trim();
      const nextEnabled = Boolean(detail.enabled);
      const previous = activeConfig.current;
      const shouldTrack =
        nextEnabled && nextId && (!previous.enabled || previous.pixelId !== nextId);

      setMetaPixelConfigState(nextId, nextEnabled);
      activeConfig.current = { pixelId: nextId, enabled: nextEnabled };

      if (shouldTrack) {
        // Re-enabling or changing the ID should immediately start tracking again.
        trackCurrentPage(true);
      }
    };

    window.addEventListener("gaxinmart-pixel-updated", handlePixelUpdate);
    return () => {
      mounted = false;
      window.removeEventListener("gaxinmart-pixel-updated", handlePixelUpdate);
    };
  }, []);

  // Track SPA route changes (App Router does not reload the page).
  useEffect(() => {
    if (!configLoaded.current) return;
    if (lastTrackedUrl.current === currentUrl) return;

    const cfgUrl = `${window.location.pathname}?${window.location.search.replace(/^\?/, "")}`;
    lastTrackedUrl.current = cfgUrl;
    trackPageView();
  }, [currentUrl]);

  return null;
}

export function MetaPixelProvider() {
  return (
    <Suspense fallback={null}>
      <MetaPixelTracker />
    </Suspense>
  );
}
