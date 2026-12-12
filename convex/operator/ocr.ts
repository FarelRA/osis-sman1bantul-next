"use node";

import { v } from "convex/values";
import { z } from "zod";
import { action } from "../_generated/server";
import { api, internal } from "../_generated/api";
import { generateStructured } from "../ai/verify";
import type { Id } from "../_generated/dataModel";

const ocrSchema = z.object({ text: z.string() });

/**
 * OCR lookup essence from the old scanner: photograph a student ID card,
 * transcribe it with the configured AI gateway, and hand back the
 * registration code / student number so the console can look the
 * participant up. Staff-only; the uploaded photo is deleted after the
 * call either way (it is never attached to a registration).
 *
 * Ownership: the caller must first register an OCR upload intent for the
 * blob (freshness-checked, operator-scoped). consumeOcr verifies that
 * intent, rate-limits per operator, and validates size/type before any
 * AI spend. Only after that gate passes does the finally block delete
 * the blob, so an unverified storage ID is never deleted here.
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
    await ctx.runMutation(api.operator.operator.consumeOcr, { formId, storageId });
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
      let code =
        text.match(/REG-[A-Z0-9]{6,}/i)?.[0]?.toUpperCase() ?? null;
      let studentNumber =
        text.match(/NISN?\s*[:#]?\s*(\d{6,})/i)?.[1] ??
        text.match(/\b\d{10}\b/)?.[0] ??
        null;
      if (!code && !studentNumber) {
        // Name fallback (old scanner behavior): cards often show only a
        // name and a short number, so search participant names from the
        // transcribed text. Hits are scored by name-token overlap with
        // the transcript instead of blindly taking the first hit, which
        // could load the wrong participant for a common first name.
        const words = text
          .split(/[^A-Za-z ]+/)
          .map((w) => w.trim().toLowerCase())
          .filter((w) => w.length >= 3);
        const candidates = new Map<
          string,
          { code: string; studentNumber: string | null; name: string }
        >();
        for (const word of [...new Set(words)].slice(0, 6)) {
          const hits = await ctx.runQuery(api.operator.operator.searchParticipants, {
            formId,
            query: word,
          });
          for (const hit of hits) {
            if (!candidates.has(hit.code)) {
              candidates.set(hit.code, {
                code: hit.code,
                studentNumber: hit.studentNumber,
                name: hit.name,
              });
            }
          }
        }
        let best: { code: string; studentNumber: string | null } | null = null;
        let bestScore = 0;
        for (const cand of candidates.values()) {
          const tokens = cand.name
            .toLowerCase()
            .split(/[^a-z ]+/)
            .map((s) => s.trim())
            .filter(Boolean);
          const score = tokens.filter((tok) => words.includes(tok)).length;
          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }
        if (best) {
          code = best.code;
          studentNumber = best.studentNumber;
        }
      }
      return { code, studentNumber, text };
    } finally {
      // Delete only when nothing else references the blob: the intent
      // was consumed at gate time, so any remaining reference means the
      // blob was repurposed/attached elsewhere and must survive.
      const refs = await ctx
        .runQuery(internal.operator.operator.blobRefCountExcludingIntents, {
          storageId,
        })
        .catch(() => 1);
      if (refs === 0) {
        await ctx.storage.delete(storageId as Id<"_storage">).catch(() => undefined);
      }
    }
  },
});
