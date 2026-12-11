"use client";

import { useSyncExternalStore } from "react";
import { useFormatter } from "next-intl";

function subscribe(onChange: () => void) {
  const id = setInterval(onChange, 1000);
  return () => clearInterval(id);
}

function getSnapshot() {
  return Math.floor(Date.now() / 1000);
}

function getServerSnapshot() {
  return 0;
}

function parts(target: number, now: number) {
  const diff = Math.max(0, target - now);
  return {
    days: Math.floor(diff / 86_400_000),
    hours: Math.floor(diff / 3_600_000) % 24,
    minutes: Math.floor(diff / 60_000) % 60,
    seconds: Math.floor(diff / 1_000) % 60,
  };
}

export function Countdown({
  target,
  locale,
}: {
  target: number;
  locale: string;
}) {
  const format = useFormatter();
  const seconds = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const now = seconds === 0 ? null : seconds * 1000;

  const p = now === null ? null : parts(target, now);
  const cells: Array<[string, number]> = p
    ? [
        [locale === "en" ? "days" : "hari", p.days],
        [locale === "en" ? "hrs" : "jam", p.hours],
        [locale === "en" ? "min" : "mnt", p.minutes],
        [locale === "en" ? "sec" : "dtk", p.seconds],
      ]
    : [];

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-sm font-medium text-muted-foreground">
        {format.dateTime(new Date(target), "long")}
      </span>
      {p ? (
        <div className="flex gap-2" aria-live="off">
          {cells.map(([label, value]) => (
            <div
              key={label}
              className="min-w-14 rounded-lg bg-navy-800 px-2 py-1 text-center text-white dark:bg-navy-700"
            >
              <div className="text-lg leading-none font-bold tabular-nums">
                {value}
              </div>
              <div className="text-[10px] tracking-wide uppercase opacity-80">
                {label}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
