"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Menu, X } from "lucide-react";

export function SiteHeader() {
  const t = useTranslations("Nav");
  const common = useTranslations("Common");
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // usePathname returns the LOCALIZED pathname (/acara/...), while link
  // hrefs are internal (/events). Map the first segment back so active
  // styling and aria-current work in both locales, including details.
  const SEGMENT_TO_INTERNAL: Record<string, string> = {
    acara: "events",
    ekskul: "clubs",
    komunitas: "communities",
    tentang: "about",
    kontak: "contact",
  };
  const firstSegment = pathname.split("/").filter(Boolean)[0] ?? "";
  const currentInternal = SEGMENT_TO_INTERNAL[firstSegment] ?? firstSegment;
  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    const internal = href.replace(/^\//, "");
    return currentInternal === internal;
  };

  const links = [
    { href: "/" as const, label: t("home") },
    { href: "/sekbid" as const, label: t("council") },
    { href: "/events" as const, label: t("events") },
    { href: "/clubs" as const, label: t("clubs") },
    { href: "/communities" as const, label: t("communities") },
    { href: "/blog" as const, label: t("blog") },
    { href: "/twibbon" as const, label: t("twibbon") },
    { href: "/about" as const, label: t("about") },
  ];

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-all duration-300",
        scrolled || open
          ? "bg-background/85 shadow-sm backdrop-blur-md"
          : "bg-gradient-to-b from-navy-950/60 to-transparent",
      )}
    >
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-bold">
          <Image
            src="/osis-square.webp"
            alt="OSIS SMAN 1 Bantul"
            width={36}
            height={36}
            className="size-9 rounded-full object-cover"
            priority
          />
          <span
            className={cn(
              "leading-tight",
              !scrolled && !open ? "text-white" : "text-foreground",
            )}
          >
            OSIS
            <span className="block text-[11px] font-medium opacity-80">
              SMAN 1 Bantul
            </span>
          </span>
        </Link>
        <nav className="hidden items-center gap-6 md:flex" aria-label="Main">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isActive(l.href) ? "page" : undefined}
              className={cn(
                "text-sm font-medium transition-colors",
                isActive(l.href)
                  ? "text-navy-700 dark:text-navy-300"
                  : !scrolled
                    ? "text-white/85 hover:text-white"
                    : "text-muted-foreground hover:text-foreground",
              )}
            >
              {l.label}
            </Link>
          ))}
          <span className={!scrolled ? "text-white" : undefined}>
            <ThemeToggle />
          </span>
          <span className={!scrolled ? "text-white" : undefined}>
            <LanguageSwitcher />
          </span>
          <Button asChild size="sm" variant="secondary">
            <Link href="/contact">{t("contact")}</Link>
          </Button>
        </nav>
        <div className="flex items-center gap-1 md:hidden">
          <span className={!scrolled && !open ? "text-white" : undefined}>
            <ThemeToggle />
          </span>
          <span className={!scrolled && !open ? "text-white" : undefined}>
            <LanguageSwitcher />
          </span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setOpen(!open)}
            aria-label={open ? common("close") : common("menu")}
            className={!scrolled && !open ? "text-white" : undefined}
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </Button>
        </div>
      </div>
      {open ? (
        <nav
          className="border-t bg-background px-4 py-3 md:hidden"
          aria-label="Mobile"
        >
          <ul className="flex flex-col">
            {links.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  aria-current={isActive(l.href) ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "block rounded-md px-3 py-2 text-sm font-medium",
                    isActive(l.href)
                      ? "bg-navy-700 text-white"
                      : "hover:bg-muted",
                  )}
                >
                  {l.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/contact"
                onClick={() => setOpen(false)}
                className="mt-1 block rounded-md bg-navy-700 px-3 py-2 text-center text-sm font-medium text-white"
              >
                {t("contact")}
              </Link>
            </li>
          </ul>
        </nav>
      ) : null}
      <span className="sr-only">{common("appName")}</span>
    </header>
  );
}
