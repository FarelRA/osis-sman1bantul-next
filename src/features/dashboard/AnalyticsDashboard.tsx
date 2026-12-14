"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConfirmDeleteButton } from "@/features/dashboard/fields";

export function AnalyticsDashboard() {
  const t = useTranslations("Admin");
  const [rangeValue, setRangeValue] = useState("7");
  const stats = useQuery(
    api.analytics.getDashboardStats,
    rangeValue === "12h"
      ? { rangeHours: 12 }
      : rangeValue === "24h"
        ? { rangeHours: 24 }
        : { rangeDays: Number(rangeValue) },
  );
  const recentVisits = useQuery(api.analytics.listRecentVisits, { limit: 50 });
  const clearViews = useMutation(api.analytics.clearPageViews);

  if (stats === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;
  }

  const maxCount = Math.max(1, ...stats.series.map((d) => d.count));

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{t("analytics")}</h1>
        <span className="ml-auto flex items-center gap-2">
          <Select value={rangeValue} onValueChange={setRangeValue}>
            <SelectTrigger aria-label={t("viewsSeries")} className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="12h">{t("range12Hours")}</SelectItem>
              <SelectItem value="24h">{t("range24Hours")}</SelectItem>
              <SelectItem value="7">{t("range7Days")}</SelectItem>
              <SelectItem value="30">{t("range30Days")}</SelectItem>
              <SelectItem value="90">{t("range90Days")}</SelectItem>
              <SelectItem value="365">{t("range365Days")}</SelectItem>
            </SelectContent>
          </Select>
          <ConfirmDeleteButton
            label={t("clearViews")}
            confirmLabel={t("confirmDelete")}
            onConfirm={async () => {
              try {
                // Each call deletes at most 20,000 rows; loop until a
                // short batch proves the table is empty.
                let total = 0;
                for (let i = 0; i < 10; i += 1) {
                  const res = await clearViews({});
                  total += res.deleted;
                  if (res.deleted < 20000) break;
                }
                toast.success(`${t("saved")} (${total})`);
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Failed");
              }
            }}
          />
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t("viewsToday")} value={stats.viewsToday} />
        <StatCard label={t("uniqueVisitors")} value={stats.uniqueVisitors} />
        <StatCard label={t("registrationsToday")} value={stats.registrationsToday} />
        <StatCard label={t("pendingVerification")} value={stats.pendingVerification} />
        <StatCard label={t("upcomingEvents")} value={stats.upcomingEvents} />
      </div>

      <Card>
        <CardHeader><CardTitle>{t("viewsSeries")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {stats.series.map((d) => (
            <div key={d.day} className="flex items-center gap-3 text-sm">
              <span className="w-24 font-mono text-xs">{d.day}</span>
              <div className="h-5 flex-1 rounded bg-muted">
                <div
                  className="h-full rounded bg-navy-700"
                  style={{ width: `${Math.round((d.count / maxCount) * 100)}%` }}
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
      {stats.truncated ? (
        <p role="status" className="text-xs text-amber-600 dark:text-amber-400">
          {t("analyticsTruncated")}
        </p>
      ) : null}

      <Card>
        <CardHeader><CardTitle>{t("recentVisits")}</CardTitle></CardHeader>
        <CardContent>
          {recentVisits === undefined ? (
            <p className="text-sm text-muted-foreground">{t("loading")}</p>
          ) : recentVisits.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noDataYet")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("path")}</TableHead>
                  <TableHead>IP</TableHead>
                  <TableHead>User agent</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentVisits.map((v, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-mono text-xs">
                      {v.day} {v.hour ?? ""} {v.path}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{v.ip ?? "-"}</TableCell>
                    <TableCell className="max-w-xs truncate text-xs">{v.userAgent ?? "-"}</TableCell>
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
