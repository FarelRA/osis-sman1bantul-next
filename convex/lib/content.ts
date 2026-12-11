import type { GenericMutationCtx, GenericQueryCtx } from "convex/server";
import type { DataModel, Id } from "../_generated/dataModel";
import { localeFallbackChain, type Locale } from "./locale";

export type Ctx = GenericQueryCtx<DataModel> | GenericMutationCtx<DataModel>;

export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  if (slug.length === 0) throw new Error("Title produces an empty slug");
  return slug;
}

type LocalizedRow = { locale: Locale };

/** Pick requested locale, else default-locale fallback (plan §6.1). */
export function resolveLocalized<T extends LocalizedRow>(
  rows: T[],
  locale: Locale,
): { row: T; resolvedLocale: Locale } | null {
  for (const candidate of localeFallbackChain(locale)) {
    const row = rows.find((r) => r.locale === candidate);
    if (row) return { row, resolvedLocale: row.locale };
  }
  return null;
}

type SlugRow = { _id: string; slug: string };

/**
 * Make a slug unique within (table, locale) by suffixing -2, -3, ...
 * `findByLocaleSlug` is supplied per-entity so call sites stay fully typed.
 */
export async function uniqueSlug(
  findByLocaleSlug: (locale: Locale, slug: string) => Promise<SlugRow[]>,
  locale: Locale,
  base: string,
  excludeTranslationId?: string,
): Promise<string> {
  const wanted = slugify(base);
  let candidate = wanted;
  let n = 2;
  for (;;) {
    const rows = await findByLocaleSlug(locale, candidate);
    const clash = rows.find((r) => r._id !== excludeTranslationId);
    if (!clash) return candidate;
    // Keep suffixing until a verified-free slug is found. Never return an
    // unchecked candidate: two concurrent writers could pick the same one.
    candidate = `${wanted}-${n}`;
    n += 1;
  }
}

export async function storageUrl(
  ctx: Ctx,
  storageId: Id<"_storage"> | undefined,
): Promise<string | null> {
  if (!storageId) return null;
  return await ctx.storage.getUrl(storageId);
}
