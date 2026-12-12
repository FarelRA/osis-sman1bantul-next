"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";
import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Cycles light -> dark -> system, so the provider default ("system")
 * stays reachable after an explicit choice. Before mount, a neutral
 * system icon avoids a wrong-icon flash for either preference.
 */
export function ThemeToggle() {
  const t = useTranslations("Common");
  const { theme, resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const isDark = resolvedTheme === "dark";
  const currentLabel =
    theme === "light" ? t("themeLight") : theme === "dark" ? t("themeDark") : t("themeSystem");
  const nextLabel =
    theme === "light" ? t("themeDark") : theme === "dark" ? t("themeSystem") : t("themeLight");

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={`${t("theme")}: ${currentLabel} (${nextLabel})`}
      title={`${t("theme")}: ${currentLabel}`}
      onClick={() =>
        setTheme(theme === "light" ? "dark" : theme === "dark" ? "system" : "light")
      }
    >
      {!mounted || theme === "system" ? (
        <Monitor className="size-4" />
      ) : isDark ? (
        <Sun className="size-4" />
      ) : (
        <Moon className="size-4" />
      )}
    </Button>
  );
}
