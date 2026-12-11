import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const secret = process.env.TRACKING_SECRET;
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!secret || !convexUrl) return NextResponse.json({ ok: false }, { status: 503 });

  let body: {
    path?: unknown;
    referrer?: unknown;
    utm?: { source?: unknown; medium?: unknown; campaign?: unknown };
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const path = typeof body.path === "string" ? body.path : "/";
  let referrerHost: string | undefined;
  if (typeof body.referrer === "string" && body.referrer) {
    try {
      referrerHost = new URL(body.referrer).host;
    } catch {
      referrerHost = undefined;
    }
  }
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 80) : undefined);

  try {
    const client = new ConvexHttpClient(convexUrl);
    await client.action(api.analytics.ingestPageView, {
      secret,
      path,
      referrerHost,
      utm: {
        source: str(body.utm?.source),
        medium: str(body.utm?.medium),
        campaign: str(body.utm?.campaign),
      },
    });
  } catch {
    // Analytics must never break the page; swallow errors.
  }
  return NextResponse.json({ ok: true });
}
