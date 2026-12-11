"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Privacy-light first-party pageview reporting (path + referrer host + UTM
 * only). Calls the public Convex mutation directly over the app websocket:
 * no proxy route and no shared secret, because the deployment URL is
 * public anyway and a secret forwarded through a Next.js route never
 * authenticated the browser. Abuse control lives server-side in the
 * mutation (per-IP rate limit + strict sanitization).
 */
export function PageViewTracker() {
  const pathname = usePathname();
  const record = useMutation(api.analytics.recordPageView);
  const lastSent = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || lastSent.current === pathname) return;
    lastSent.current = pathname;
    const params = new URLSearchParams(window.location.search);
    void record({
      path: pathname,
      referrer: document.referrer || undefined,
      utm: {
        source: params.get("utm_source") ?? undefined,
        medium: params.get("utm_medium") ?? undefined,
        campaign: params.get("utm_campaign") ?? undefined,
      },
    }).catch(() => {
      // Analytics is fire-and-forget; a failed beacon never breaks the page.
    });
  }, [pathname, record]);

  return null;
}
