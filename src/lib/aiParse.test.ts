import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseStructuredJson } from "../../convex/ai/verify";

const schema = z.object({
  valid: z.boolean(),
  confidence: z.number(),
  issues: z.array(z.string()),
});

describe("parseStructuredJson", () => {
  it("parses a bare JSON object", () => {
    expect(
      parseStructuredJson('{"valid":true,"confidence":90,"issues":[]}', schema),
    ).toEqual({ valid: true, confidence: 90, issues: [] });
  });

  it("strips markdown fences and surrounding prose", () => {
    const text =
      'Here is the result:\n```json\n{"valid":false,"confidence":10,"issues":["blurry"]}\n```\nDone.';
    expect(parseStructuredJson(text, schema).valid).toBe(false);
  });

  it("throws on no JSON and on schema mismatch", () => {
    expect(() => parseStructuredJson("no json here", schema)).toThrow();
    expect(() =>
      parseStructuredJson('{"valid":"yes","confidence":1,"issues":[]}', schema),
    ).toThrow();
  });
});
