"use node";

import { z } from "zod";
import { v } from "convex/values";
import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { consume } from "../lib/rateLimits";
import type { Id } from "../_generated/dataModel";

const studentIdSchema = z.object({
  valid: z.boolean(),
  confidence: z.number(),
  name_match: z.boolean(),
  school_match: z.boolean(),
  is_physical_card: z.boolean(),
  detected_name: z.string().nullable(),
  detected_school: z.string().nullable(),
  issues: z.array(z.string()),
});

const paymentSchema = z.object({
  valid: z.boolean(),
  confidence: z.number(),
  amount_match: z.boolean(),
  account_match: z.boolean(),
  is_completed_transaction: z.boolean(),
  detected_amount: z.number().nullable(),
  detected_account: z.string().nullable(),
  issues: z.array(z.string()),
});

/**
 * Prompt-engineered structured output via the /api/ai-verify proxy
 * (gateway rejects response_format=json_schema AND blocks Convex egress
 * at its Cloudflare edge; the proxy connects direct-to-origin (see
 * DECISIONS "AI gateway egress"). We instruct "ONLY a JSON object",
 * extract the outermost {...}, and zod-parse. Any failure throws, which the
 * caller records as an AI error -> human review queue (never auto-fail).
 */
export async function generateStructured<T>(
  prompt: string,
  schema: z.ZodType<T>,
  bytes: Uint8Array,
  mime: string,
): Promise<T> {
  const secret = process.env.AI_PROXY_SECRET;
  if (!secret) throw new Error("AI_PROXY_SECRET is not configured");
  const proxyUrl = `${process.env.AI_PROXY_URL ?? "https://osis.farel.is-a.dev"}/api/ai-verify`;
  // Chunked base64 (images can be a few hundred KB).
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  const res = await fetch(proxyUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      secret,
      prompt,
      mime,
      imageBase64: btoa(binary),
    }),
  });
  if (!res.ok) {
    throw new Error(`AI proxy failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  }
  const data = (await res.json()) as { text?: string; model?: string };
  if (!data.text) throw new Error("AI proxy returned no text");
  return parseStructuredJson(data.text, schema);
}

export function parseStructuredJson<T>(text: string, schema: z.ZodType<T>): T {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`AI response contained no JSON object: ${text.slice(0, 200)}`);
  }
  const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
  return schema.parse(parsed);
}


async function fetchImageBytes(
  ctx: { storage: { getUrl: (id: Id<"_storage">) => Promise<string | null> } },
  storageId: Id<"_storage">,
) {
  const url = await ctx.storage.getUrl(storageId);
  if (!url) throw new Error("Stored file URL missing");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`File fetch failed (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const mime = res.headers.get("content-type")?.split(";")[0];
  if (!mime) throw new Error("Stored file has no content type");
  return { bytes, mime };
}

export const runStudentIdVerification = internalAction({
  args: { registrationId: v.id("registrations") },
  returns: v.null(),
  handler: async (ctx, { registrationId }) => {
    const fail = async (message: string) => {
      await ctx.runMutation(internal.registrations.internal.applyAiResult, {
        registrationId,
        kind: "student_id",
        outcome: { status: "error", message: message.slice(0, 300) },
      });
    };
    try {
      await consume(ctx as never, "aiVerify", String(registrationId));
    } catch (e) {
      await fail(`Rate limited: ${String(e).slice(0, 120)}`).catch((e) => console.error("Failed to record AI error outcome", e));
      return null;
    }
    try {
      const reg = await ctx.runQuery(
        internal.registrations.internal.getForAi,
        { registrationId },
      );
      if (!reg?.documentStorageId) throw new Error("No document uploaded");
      const fullNameRaw = reg.data.full_name ?? reg.data.name;
      if (typeof fullNameRaw !== "string" || fullNameRaw.trim() === "") {
        throw new Error("Identity name field is missing from the submission");
      }
      const fullName = fullNameRaw;
      const school = String(reg.data.school_origin ?? "Unknown");
      const prompt = `You are verifying a student or child ID card image. Check: (1) real physical card, not screenshot/photocopy/edited; (2) student/child ID; (3) readable name matches "${fullName}" (minor spelling/order differences OK); (4) readable school matches "${school}" (child IDs may omit school). Be lenient about abbreviations. Reply with ONLY a JSON object (no markdown fences) with keys: valid (boolean), confidence (number 0-100), name_match (boolean), school_match (boolean), is_physical_card (boolean), detected_name (string or null), detected_school (string or null), issues (array of strings).`;
      const { bytes, mime } = await fetchImageBytes(ctx, reg.documentStorageId);
      const modelId = process.env.AI_MODEL;
      if (!modelId) throw new Error("AI_MODEL is not configured");
      const output = await generateStructured(prompt, studentIdSchema, bytes, mime);
      await ctx.runMutation(internal.registrations.internal.applyAiResult, {
        registrationId,
        kind: "student_id",
        outcome: {
          status: "scored",
          result: {
            valid: output.valid,
            confidence: Math.round(output.confidence),
            checks: {
              name_match: output.name_match,
              school_match: output.school_match,
              is_physical_card: output.is_physical_card,
            },
            detected: {
              name: output.detected_name,
              school: output.detected_school,
            },
            issues: output.issues,
            model: modelId,
          },
        },
      });
    } catch (e) {
      await fail(e instanceof Error ? e.message : String(e)).catch((e) => console.error("Failed to record AI error outcome", e));
    }
    return null;
  },
});

export const runPaymentVerification = internalAction({
  args: { registrationId: v.id("registrations") },
  returns: v.null(),
  handler: async (ctx, { registrationId }) => {
    const fail = async (message: string) => {
      await ctx.runMutation(internal.registrations.internal.applyAiResult, {
        registrationId,
        kind: "payment",
        outcome: { status: "error", message: message.slice(0, 300) },
      });
    };
    try {
      await consume(ctx as never, "aiVerify", String(registrationId));
    } catch (e) {
      await fail(`Rate limited: ${String(e).slice(0, 120)}`).catch((e) => console.error("Failed to record AI error outcome", e));
      return null;
    }
    try {
      const reg = await ctx.runQuery(
        internal.registrations.internal.getForAi,
        { registrationId },
      );
      if (!reg?.paymentProofStorageId) throw new Error("No payment proof uploaded");
      const accounts = reg.bankAccounts
        .map((a, i) => `${i + 1}. ${a.bankName} - ${a.accountNumber} - ${a.accountHolder}`)
        .join("\n");
      if (reg.feeIDR === null) throw new Error("Payment fee is not configured on the form");
      const prompt = `You are verifying a bank/wallet transfer confirmation screenshot. Expected fee: Rp${reg.feeIDR}. Valid destination accounts:\n${accounts || "(none configured)"}\nCheck: (1) real completed transaction screenshot, not edited; (2) status successful/completed; (3) amount matches expected fee; (4) destination matches ANY listed account; (5) transaction is recent. Report detected amount/account or null. Reply with ONLY a JSON object (no markdown fences) with keys: valid (boolean), confidence (number 0-100), amount_match (boolean), account_match (boolean), is_completed_transaction (boolean), detected_amount (number or null), detected_account (string or null), issues (array of strings).`;
      const { bytes, mime } = await fetchImageBytes(ctx, reg.paymentProofStorageId);
      const modelId = process.env.AI_MODEL;
      if (!modelId) throw new Error("AI_MODEL is not configured");
      const output = await generateStructured(prompt, paymentSchema, bytes, mime);
      await ctx.runMutation(internal.registrations.internal.applyAiResult, {
        registrationId,
        kind: "payment",
        outcome: {
          status: "scored",
          result: {
            valid: output.valid,
            confidence: Math.round(output.confidence),
            checks: {
              amount_match: output.amount_match,
              account_match: output.account_match,
              is_completed_transaction: output.is_completed_transaction,
            },
            detected: {
              amount:
                output.detected_amount === null
                  ? null
                  : String(output.detected_amount),
              account: output.detected_account,
            },
            issues: output.issues,
            model: modelId,
          },
        },
      });
    } catch (e) {
      await fail(e instanceof Error ? e.message : String(e)).catch((e) => console.error("Failed to record AI error outcome", e));
    }
    return null;
  },
});
