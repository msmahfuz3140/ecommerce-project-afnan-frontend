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

  useEffect(() => {
    let mounted = true;

    const loadAndInit = async () => {
      const cfg = await fetchPixelSettings();
      if (!mounted) return;
      setMetaPixelConfigState(cfg.pixelId, cfg.enabled);
      configLoaded.current = true;

      if (cfg.enabled && cfg.pixelId) {
        const currentUrl = `${pathname}?${searchParams?.toString() || ""}`;
        if (lastTrackedUrl.current !== currentUrl) {
          lastTrackedUrl.current = currentUrl;
          trackPageView();
        }
      }
    };

    loadAndInit();

    const handlePixelUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail) {
        setMetaPixelConfigState(detail.pixelId || "", Boolean(detail.enabled));
      }
    };

    window.addEventListener("gaxinmart-pixel-updated", handlePixelUpdate);
    return () => {
      mounted = false;
      window.removeEventListener("gaxinmart-pixel-updated", handlePixelUpdate);
    };
  }, []);

  useEffect(() => {
    if (!configLoaded.current) return;
    const currentUrl = `${pathname}?${searchParams?.toString() || ""}`;
    if (lastTrackedUrl.current !== currentUrl) {
      lastTrackedUrl.current = currentUrl;
      trackPageView();
    }
  }, [pathname, searchParams]);

  return null;
}

export function MetaPixelProvider() {
  return (
    <Suspense fallback={null}>
      <MetaPixelTracker />
    </Suspense>
  );
}
