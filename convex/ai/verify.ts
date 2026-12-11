"use node";

import { generateText, Output } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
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

function provider() {
  const apiKey = process.env.AI_API_KEY;
  const baseURL = process.env.AI_API_URL;
  const model = process.env.AI_MODEL;
  if (!apiKey || !baseURL || !model) {
    throw new Error(
      "AI provider env (AI_API_KEY/AI_API_URL/AI_MODEL) is not configured",
    );
  }
  return {
    model: createOpenAICompatible({ name: "gateway", baseURL, apiKey })(model),
    modelId: model,
  };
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
  const mime = res.headers.get("content-type")?.split(";")[0] ?? "image/jpeg";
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
      await fail(`Rate limited: ${String(e).slice(0, 120)}`).catch(() => {});
      return null;
    }
    try {
      const reg = await ctx.runQuery(
        internal.registrations.internal.getForAi,
        { registrationId },
      );
      if (!reg?.documentStorageId) throw new Error("No document uploaded");
      const fullName = String(reg.data.full_name ?? reg.data.name ?? "Unknown");
      const school = String(reg.data.school_origin ?? "Unknown");
      const prompt = `You are verifying a student or child ID card image. Check: (1) real physical card, not screenshot/photocopy/edited; (2) student/child ID; (3) readable name matches "${fullName}" (minor spelling/order differences OK); (4) readable school matches "${school}" (child IDs may omit school). Be lenient about abbreviations.`;
      const { bytes, mime } = await fetchImageBytes(ctx, reg.documentStorageId);
      const { model, modelId } = provider();
      const { output } = await generateText({
        model,
        output: Output.object({ schema: studentIdSchema }),
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "file", mediaType: mime, data: bytes },
            ],
          },
        ],
      });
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
      await fail(e instanceof Error ? e.message : String(e)).catch(() => {});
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
      await fail(`Rate limited: ${String(e).slice(0, 120)}`).catch(() => {});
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
      const prompt = `You are verifying a bank/wallet transfer confirmation screenshot. Expected fee: Rp${reg.feeIDR ?? "?"}. Valid destination accounts:\n${accounts || "(none configured)"}\nCheck: (1) real completed transaction screenshot, not edited; (2) status successful/completed; (3) amount matches expected fee; (4) destination matches ANY listed account; (5) transaction is recent. Report detected amount/account or null.`;
      const { bytes, mime } = await fetchImageBytes(ctx, reg.paymentProofStorageId);
      const { model, modelId } = provider();
      const { output } = await generateText({
        model,
        output: Output.object({ schema: paymentSchema }),
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "file", mediaType: mime, data: bytes },
            ],
          },
        ],
      });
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
      await fail(e instanceof Error ? e.message : String(e)).catch(() => {});
    }
    return null;
  },
});
