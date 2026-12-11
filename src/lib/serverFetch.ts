import { fetchQuery } from "convex/nextjs";
import { connection } from "next/server";
import type { FunctionReference } from "convex/server";

/**
 * Server-side Convex query (public/site data in Server Components).
 * `connection()` opts the caller into dynamic rendering per Cache Components
 * rules (raw fetchQuery during prerender is a blocking-value error).
 * Trade-off accepted for v1: content pages stream as dynamic holes behind a
 * static shell; revisit with `"use cache"` + tags once Convex mutations can
 * invalidate Next tags (needs a revalidation webhook).
 */
export async function serverQuery<Fn extends FunctionReference<"query">>(
  query: Fn,
  args: Fn["_args"],
): Promise<Fn["_returnType"]> {
  await connection();
  return await fetchQuery(query, args);
}
