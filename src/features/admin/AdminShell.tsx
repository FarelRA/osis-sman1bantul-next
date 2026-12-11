"use client";

import type { ReactNode } from "react";
import { useEffect } from "react";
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
  href: "/admin" | "/admin/events" | "/admin/blog" | "/admin/organizations" | "/admin/divisions" | "/admin/twibbons" | "/admin/about" | "/admin/media" | "/admin/users" | "/admin/forms" | "/admin/analytics" | "/admin/security";
  labelKey: "dashboard" | "events" | "blog" | "organizations" | "divisions" | "twibbons" | "about" | "media" | "users" | "forms" | "analytics" | "security";
  Icon: LucideIcon;
  siteAdminOnly?: boolean;
};

const ITEMS: Item[] = [
  { href: "/admin", labelKey: "dashboard", Icon: LayoutDashboard },
  { href: "/admin/events", labelKey: "events", Icon: CalendarDays, siteAdminOnly: true },
  { href: "/admin/blog", labelKey: "blog", Icon: Newspaper, siteAdminOnly: true },
  { href: "/admin/organizations", labelKey: "organizations", Icon: Shapes, siteAdminOnly: true },
  { href: "/admin/divisions", labelKey: "divisions", Icon: Trophy, siteAdminOnly: true },
  { href: "/admin/twibbons", labelKey: "twibbons", Icon: FileImage, siteAdminOnly: true },
  { href: "/admin/about", labelKey: "about", Icon: Settings, siteAdminOnly: true },
  { href: "/admin/media", labelKey: "media", Icon: Images, siteAdminOnly: true },
  { href: "/admin/users", labelKey: "users", Icon: Users, siteAdminOnly: true },
  { href: "/admin/forms", labelKey: "forms", Icon: ClipboardList },
  { href: "/admin/analytics", labelKey: "analytics", Icon: BarChart3, siteAdminOnly: true },
  { href: "/admin/security", labelKey: "security", Icon: KeyRound },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations("Admin");
  const common = useTranslations("Common");
  const me = useQuery(api.users.getMe);
  const pathname = usePathname();
  const router = useRouter();
  const { signOut } = useAuthActions();

  const role = me?.role;
  useEffect(() => {
    if (role === "operator") router.replace("/operator");
  }, [role, router]);

  if (me === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{common("loading")}</p>;
  }
  if (me === null) return null;
  if (role === "operator") return null;

  const visible = ITEMS.filter(
    (i) => !i.siteAdminOnly || role === "site_admin",
  );

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center justify-between px-2 py-1">
            <span className="font-bold">OSIS Admin</span>
            <LanguageSwitcher />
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
                <Home className="mr-2 size-4" /> {t("dashboard") === "Dashboard" ? "Home" : "Beranda"}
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
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
