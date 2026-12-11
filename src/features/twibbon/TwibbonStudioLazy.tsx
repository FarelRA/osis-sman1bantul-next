"use client";

import dynamic from "next/dynamic";

export const TwibbonStudio = dynamic(
  () => import("./TwibbonStudio").then((m) => m.TwibbonStudio),
  { ssr: false },
);
