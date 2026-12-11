"use client";

import { useTranslations } from "next-intl";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function AnalyticsDashboard() {
  const t = useTranslations("Admin");
  const stats = useQuery(api.analytics.getDashboardStats);

  if (stats === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;
  }

  const maxDay = Math.max(1, ...stats.last7Days.map((d) => d.count));

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">{t("analytics")}</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t("viewsToday")} value={stats.viewsToday} />
        <StatCard label={t("registrationsToday")} value={stats.registrationsToday} />
        <StatCard label={t("pendingVerification")} value={stats.pendingVerification} />
        <StatCard label={t("upcomingEvents")} value={stats.upcomingEvents} />
      </div>

      <Card>
        <CardHeader><CardTitle>{t("last7Days")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {stats.last7Days.map((d) => (
            <div key={d.day} className="flex items-center gap-3 text-sm">
              <span className="w-24 font-mono text-xs">{d.day}</span>
              <div className="h-5 flex-1 rounded bg-muted">
                <div
                  className="h-full rounded bg-navy-700"
                  style={{ width: `${Math.round((d.count / maxDay) * 100)}%` }}
                />
              </div>
              <span className="w-10 text-right tabular-nums">{d.count}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t("topPaths")}</CardTitle></CardHeader>
        <CardContent>
          {stats.topPaths.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noDataYet")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("path")}</TableHead>
                  <TableHead className="text-right">{t("views")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.topPaths.map((p) => (
                  <TableRow key={p.path}>
                    <TableCell className="font-mono text-xs">{p.path}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.count}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        {t("totalForms")}: {stats.totalForms} · {t("analyticsRetention")}
      </p>
    </main>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="text-3xl font-bold tabular-nums">{value}</div>
        <div className="mt-1 text-sm text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
  );
}
