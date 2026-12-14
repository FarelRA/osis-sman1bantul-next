import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";

/**
 * Claim-cookie setter (owner decision 2026-12-15): the wizard POSTs the
 * signed cookie value returned by startRegistration/redeemRestoreToken
 * here, and it is stored httpOnly so shared-PC browsers do not retain
 * the raw claim in localStorage-accessible form. Convex request
 * metadata carries no cookies, so the Next.js server owns set/read.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    value?: string;
  } | null;
  const value = body?.value?.trim();
  if (!value || value.length > 512) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const jar = await cookies();
  jar.set("osis-claim", value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 24 * 60 * 60,
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  const jar = await cookies();
  jar.delete("osis-claim");
  return NextResponse.json({ ok: true });
}
