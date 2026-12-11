"use client";

import { useEffect, useRef } from "react";
import { useLocale } from "next-intl";
import { useTheme } from "next-themes";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * While signed in, keep the email personalization preferences (locale /
 * theme / visited domain) in sync with the session, so verification,
 * recovery, and security emails reflect the user's current choices.
 * Registration-time capture happens in the auth forms (convex/email.ts).
 */
export function EmailPrefsSync() {
  const me = useQuery(api.users.getMe);
  const locale = useLocale();
  const { theme } = useTheme();
  const remember = useMutation(api.email.rememberEmailPreferences);
  const lastKey = useRef("");
  const email = me?.email ?? null;

  useEffect(() => {
    if (!email) return;
    const normalizedTheme =
      theme === "light" || theme === "dark" ? theme : "system";
    const origin = window.location.origin;
    const key = `${email}|${locale}|${normalizedTheme}|${origin}`;
    if (lastKey.current === key) return;
    lastKey.current = key;
    void remember({
      email,
      locale: locale === "en" ? "en" : "id",
      theme: normalizedTheme,
      origin,
    }).catch(() => {
      lastKey.current = "";
    });
  }, [email, locale, theme, remember]);

  return null;
}
