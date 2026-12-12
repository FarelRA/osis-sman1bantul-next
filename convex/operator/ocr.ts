"use node";

import { v } from "convex/values";
import { z } from "zod";
import { action } from "../_generated/server";
import { api } from "../_generated/api";
import { generateStructured } from "../ai/verify";
import type { Id } from "../_generated/dataModel";

const ocrSchema = z.object({ text: z.string() });

/**
 * OCR lookup essence from the old scanner: photograph a student ID card,
 * transcribe it with the configured AI gateway, and hand back the
 * registration code / student number so the console can look the
 * participant up. Staff-only; the uploaded photo is deleted after the
 * call either way (it is never attached to a registration).
 */
export const extractIdText = action({
  args: { formId: v.id("forms"), storageId: v.id("_storage") },
  returns: v.object({
    code: v.union(v.string(), v.null()),
    studentNumber: v.union(v.string(), v.null()),
    text: v.string(),
  }),
  handler: async (
    ctx,
    { formId, storageId },
  ): Promise<{
    code: string | null;
    studentNumber: string | null;
    text: string;
  }> => {
    const staff = await ctx.runQuery(api.operator.operator.myStaff, { formId });
    if (staff === null) {
      throw new Error("Not staff for this form");
    }
    try {
      const url = await ctx.storage.getUrl(storageId as Id<"_storage">);
      if (!url) throw new Error("Uploaded photo URL missing");
      const res = await fetch(url);
      if (!res.ok) throw new Error(`File fetch failed (${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const mime = res.headers.get("content-type")?.split(";")[0] ?? "image/jpeg";
      const parsed = await generateStructured(
        "Transcribe ALL text visible in this identity card photo exactly, " +
          'preserving any registration code (format REG-XXXXXXXXXX), names, ' +
          'and student numbers. Return ONLY a JSON object: {"text": "..."}.',
        ocrSchema,
        bytes,
        mime,
      );
      const text = parsed.text.slice(0, 2000);
      const code =
        text.match(/REG-[A-Z0-9]{6,}/i)?.[0]?.toUpperCase() ?? null;
      const studentNumber =
        text.match(/NISN?\s*[:#]?\s*(\d{6,})/i)?.[1] ??
        text.match(/\b\d{10}\b/)?.[0] ??
        null;
      return { code, studentNumber, text };
    } finally {
      await ctx.storage.delete(storageId as Id<"_storage">).catch(() => undefined);
    }
  },
});
