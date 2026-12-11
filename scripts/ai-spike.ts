/**
 * Verification spike (ops tool, not app code): proves the configured
 * OpenAI-compatible gateway + model can do vision JSON output with the
 * production payment schema. Uses the same prompt-engineered JSON method
 * as convex/ai/verify.ts (the gateway rejects response_format=json_schema;
 * verified 2026-12-11).
 * Run: set -a; source .env.local (AI_* keys); pnpm dlx tsx scripts/ai-spike.ts [image]
 */
import { readFile } from "node:fs/promises";
import { generateText } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { z } from "zod";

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

async function main() {
  const imagePath = process.argv[2] ?? "/tmp/opencode/prod-home.png";
  const apiKey = process.env.AI_API_KEY;
  const baseURL = process.env.AI_API_URL;
  const modelId = process.env.AI_MODEL;
  if (!apiKey || !baseURL || !modelId) {
    throw new Error("AI_API_KEY/AI_API_URL/AI_MODEL not set");
  }
  const bytes = new Uint8Array(await readFile(imagePath));
  const provider = createOpenAICompatible({ name: "gateway", baseURL, apiKey });
  const started = Date.now();
  const { text, usage } = await generateText({
    model: provider(modelId),
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: 'You are verifying a bank transfer confirmation screenshot. Expected fee: Rp150000. Valid accounts: BCA - 1234567890 - OSIS. Reply with ONLY a JSON object (no markdown fences) with keys: valid (boolean), confidence (number 0-100), amount_match (boolean), account_match (boolean), is_completed_transaction (boolean), detected_amount (number or null), detected_account (string or null), issues (array of strings). This image may not be a payment screenshot — judge honestly.',
          },
          { type: "file", mediaType: "image/png", data: bytes },
        ],
      },
    ],
  });
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  const output = paymentSchema.parse(
    JSON.parse(cleaned.slice(start, end + 1)) as unknown,
  );
  console.log(`model=${modelId} latencyMs=${Date.now() - started} usage=${JSON.stringify(usage)}`);
  console.log("output:", JSON.stringify(output, null, 2));
}

main().catch((e) => {
  console.error("SPIKE FAILED:", e instanceof Error ? e.message : String(e));
  process.exit(1);
});
