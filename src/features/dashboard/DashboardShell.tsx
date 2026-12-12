"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  BarChart3,
  CalendarDays,
  FileImage,
  Home,
  LayoutDashboard,
  Newspaper,
  Settings,
  Shapes,
  Trophy,
  Users,
  ClipboardList,
  Images,
  KeyRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

type Item = {
  href: "/dashboard" | "/dashboard/events" | "/dashboard/blog" | "/dashboard/organizations" | "/dashboard/divisions" | "/dashboard/twibbons" | "/dashboard/about" | "/dashboard/media" | "/dashboard/users" | "/dashboard/forms" | "/dashboard/analytics" | "/dashboard/security";
  labelKey: "dashboard" | "events" | "blog" | "organizations" | "divisions" | "twibbons" | "about" | "media" | "users" | "forms" | "analytics" | "security";
  Icon: LucideIcon;
  siteAdminOnly?: boolean;
  hideForOperator?: boolean;
};

const ITEMS: Item[] = [
  { href: "/dashboard", labelKey: "dashboard", Icon: LayoutDashboard },
  { href: "/dashboard/events", labelKey: "events", Icon: CalendarDays, siteAdminOnly: true },
  { href: "/dashboard/blog", labelKey: "blog", Icon: Newspaper, siteAdminOnly: true },
  { href: "/dashboard/organizations", labelKey: "organizations", Icon: Shapes, siteAdminOnly: true },
  { href: "/dashboard/divisions", labelKey: "divisions", Icon: Trophy, siteAdminOnly: true },
  { href: "/dashboard/twibbons", labelKey: "twibbons", Icon: FileImage, siteAdminOnly: true },
  { href: "/dashboard/about", labelKey: "about", Icon: Settings, siteAdminOnly: true },
  { href: "/dashboard/media", labelKey: "media", Icon: Images, siteAdminOnly: true },
  { href: "/dashboard/users", labelKey: "users", Icon: Users, siteAdminOnly: true },
  { href: "/dashboard/forms", labelKey: "forms", Icon: ClipboardList, hideForOperator: true },
  { href: "/dashboard/analytics", labelKey: "analytics", Icon: BarChart3, siteAdminOnly: true },
  { href: "/dashboard/security", labelKey: "security", Icon: KeyRound },
];

const SITE_ADMIN_PATHS = ITEMS.filter((i) => i.siteAdminOnly).map((i) => i.href);

function itemAllowed(item: Item, role: string | undefined): boolean {
  if (role === "pending") {
    return item.href === "/dashboard" || item.href === "/dashboard/security";
  }
  if (item.siteAdminOnly) return role === "site_admin";
  if (item.hideForOperator && role === "operator") return false;
  return true;
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const t = useTranslations("Admin");
  const common = useTranslations("Common");
  const nav = useTranslations("Nav");
  const me = useQuery(api.users.getMe);
  const pathname = usePathname();
  const router = useRouter();
  const { signOut } = useAuthActions();

  const role = me?.role;

  if (me === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{common("loading")}</p>;
  }
  if (me === null) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="text-xl font-bold">{t("noAccessTitle")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("signedOutBody")}</p>
        <Button asChild className="mt-6">
          <Link href="/login">{nav("login")}</Link>
        </Button>
      </main>
    );
  }

  const visible = ITEMS.filter((i) => itemAllowed(i, role));

  // Role gate for direct URLs: the sidebar hides items by role, and this
  // stops the page queries from crashing into the error boundary instead.
  const denied =
    role === "pending"
      ? pathname !== "/dashboard" && pathname !== "/dashboard/security"
      : role === "operator"
        ? !(
            pathname === "/dashboard" ||
            pathname === "/dashboard/security" ||
            (pathname.startsWith("/dashboard/forms/") && pathname.includes("/operator"))
          )
        : role !== "site_admin"
          ? SITE_ADMIN_PATHS.some(
              (p) => pathname === p || pathname.startsWith(`${p}/`),
            )
          : false;

  return (
    <SidebarProvider>
      <a
        href="#dashboard-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:shadow"
      >
        {common("skipToContent")}
      </a>
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center justify-between px-2 py-1">
            <span className="font-bold">OSIS Admin</span>
            <span className="flex items-center gap-1">
              <ThemeToggle />
              <LanguageSwitcher />
            </span>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>{t("content")}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {visible.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      isActive={pathname === item.href}
                    >
                      <Link href={item.href}>
                        <item.Icon className="size-4" />
                        <span>{t(item.labelKey)}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <div className="flex items-center gap-2 px-2">
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="flex-1 justify-start"
            >
              <Link href="/">
                <Home className="mr-2 size-4" /> {nav("home")}
              </Link>
            </Button>
          </div>
          <div className="px-2 text-xs text-muted-foreground">
            {me.email} · {me.role}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="mx-2 mb-2"
            onClick={async () => {
              await signOut();
              router.push("/login");
            }}
          >
            {common("signOut")}
          </Button>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <div className="flex items-center gap-2 border-b px-4 py-2 md:hidden">
          <SidebarTrigger />
          <span className="font-semibold">Admin</span>
        </div>
        {denied ? (
          <main className="mx-auto max-w-lg px-4 py-16 text-center">
            <h1 className="text-xl font-bold">{t("noAccessTitle")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{t("noAccessBody")}</p>
            <Button asChild className="mt-6">
              <Link href="/dashboard">{t("dashboard")}</Link>
            </Button>
          </main>
        ) : (
          <div id="dashboard-main" tabIndex={-1} className="outline-none">
            {children}
          </div>
        )}
      </SidebarInset>
    </SidebarProvider>
  );
}
