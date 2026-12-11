import { NextResponse } from "next/server";
import https from "node:https";
import { generateText } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

/**
 * Direct-origin fetch: the gateway hostname sits behind a Cloudflare
 * Bot Fight JS challenge that rejects datacenter egress (Vercel/Convex)
 * on POST /v1/* regardless of UA (verified 2026-12-11). When
 * AI_ORIGIN_IP is set, connect straight to the origin IP with SNI/Host
 * set to the public hostname. The connection stays TLS-verified and authenticated
 * by the API key. Falls back to global fetch when unset.
 */
function originFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const originIp = process.env.AI_ORIGIN_IP;
  if (!originIp) return fetch(input, init);
  const url = new URL(input.toString());
  return new Promise((resolve, reject) => {
    const headers = new Headers(init?.headers);
    headers.set("Host", url.hostname);
    const req = https.request(
      {
        hostname: originIp,
        servername: url.hostname,
        path: url.pathname + url.search,
        method: init?.method ?? "GET",
        headers: Object.fromEntries(headers.entries()),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolve(
            new Response(Buffer.concat(chunks), {
              status: res.statusCode ?? 502,
              headers: res.headers as Record<string, string>,
            }),
          ),
        );
      },
    );
    req.on("error", reject);
    const body = init?.body as string | Uint8Array | undefined;
    if (body !== undefined && body !== null) req.write(body);
    req.end();
  });
}

/**
 * AI verification proxy (server-to-server).
 *
 * Why this exists: the owner's OpenAI-compatible gateway sits behind
 * Cloudflare bot rules that reject Convex-cloud egress IPs (403 at the CF
 * edge even with a browser UA, verified 2026-12-11), while Vercel egress
 * passes (200). Convex actions therefore delegate the gateway call here;
 * the route is gated by AI_PROXY_SECRET shared with the Convex deployment.
 * Errors anywhere degrade to the human review queue (never auto-fail).
 */

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function POST(request: Request) {
  const secret = process.env.AI_PROXY_SECRET;
  const apiKey = process.env.AI_API_KEY;
  const baseURL = process.env.AI_API_URL;
  const modelId = process.env.AI_MODEL;
  if (!secret || !apiKey || !baseURL || !modelId) {
    return NextResponse.json({ error: "AI proxy not configured" }, { status: 503 });
  }

  let body: {
    secret?: unknown;
    prompt?: unknown;
    mime?: unknown;
    imageBase64?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  if (typeof body.secret !== "string" || !constantTimeEqual(body.secret, secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  const mime = typeof body.mime === "string" ? body.mime : "image/jpeg";
  const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
  if (!prompt || !imageBase64) {
    return NextResponse.json({ error: "prompt and image required" }, { status: 400 });
  }

  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(Buffer.from(imageBase64, "base64"));
  } catch {
    return NextResponse.json({ error: "invalid base64" }, { status: 400 });
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: "image size out of range" }, { status: 413 });
  }

  try {
    const provider = createOpenAICompatible({
      name: "gateway",
      baseURL,
      apiKey,
      fetch: originFetch as never,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
        Accept: "application/json",
      },
    });
    const { text } = await generateText({
      model: provider(modelId),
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
    return NextResponse.json({ text, model: modelId });
  } catch (e) {
    const err = e as {
      message?: string;
      statusCode?: number;
      responseBody?: string;
      cause?: { message?: string };
      name?: string;
    };
    return NextResponse.json(
      {
        error: err.message || err.cause?.message || err.name || "unknown",
        statusCode: err.statusCode,
        bodyStart: err.responseBody?.slice(0, 300),
      },
      { status: 502 },
    );
  }
}
