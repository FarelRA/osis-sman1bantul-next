import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  authenticatePasskey,
  fromBase64URL,
  isPasskeyCancelled,
  toBase64URL,
  type WireRequestOptions,
} from "./passkeyCeremonies";

const credentialsGet = vi.fn();

beforeEach(() => {
  credentialsGet.mockReset();
  vi.stubGlobal("navigator", { credentials: { get: credentialsGet } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function bytesOf(buf: ArrayBuffer): number[] {
  return [...new Uint8Array(buf)];
}

describe("base64url helpers", () => {
  it("round-trips all byte values", () => {
    const bytes = new Uint8Array(256);
    for (let i = 0; i < 256; i++) bytes[i] = i;
    const encoded = toBase64URL(bytes);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(bytesOf(fromBase64URL(encoded))).toEqual([...bytes]);
  });

  it("round-trips across the chunk boundary for large inputs", () => {
    const bytes = new Uint8Array(0x8000 + 123);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) % 251;
    expect(bytesOf(fromBase64URL(toBase64URL(bytes)))).toEqual([...bytes]);
  });

  it("accepts ArrayBuffer input and encodes empty input as empty", () => {
    expect(toBase64URL(new Uint8Array([72, 101, 108, 108, 111]).buffer)).toBe("SGVsbG8");
    expect(toBase64URL(new Uint8Array([]))).toBe("");
    expect(bytesOf(fromBase64URL(""))).toEqual([]);
  });

  it("decodes known vectors including url-safe alphabet and missing padding", () => {
    expect(bytesOf(fromBase64URL("SGVsbG8"))).toEqual([72, 101, 108, 108, 111]);
    expect(bytesOf(fromBase64URL("-_8"))).toEqual([251, 255]);
    expect(bytesOf(fromBase64URL("QQ"))).toEqual([65]);
    expect(bytesOf(fromBase64URL("QUE"))).toEqual([65, 65]);
    expect(bytesOf(fromBase64URL("QUE="))).toEqual([65, 65]);
  });
});

function fakeCredential(overrides: {
  userHandle?: ArrayBuffer | null;
} = {}) {
  const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
  return {
    id: "cred-1",
    rawId: enc("raw-id"),
    response: {
      clientDataJSON: enc("client-data"),
      authenticatorData: enc("auth-data"),
      signature: enc("sig"),
      userHandle: overrides.userHandle === undefined ? null : overrides.userHandle,
    },
  };
}

const options: WireRequestOptions = {
  challenge: toBase64URL(new Uint8Array([1, 2, 3])),
  timeout: 540000,
  rpId: "farel.is-a.dev",
  allowCredentials: [
    { id: toBase64URL(new Uint8Array([9, 9])), type: "public-key", transports: ["internal"] },
    { id: toBase64URL(new Uint8Array([7])), type: "public-key" },
  ],
  userVerification: "required",
};

describe("authenticatePasskey", () => {
  it("decodes options and encodes the assertion response", async () => {
    credentialsGet.mockResolvedValue(fakeCredential());
    const out = await authenticatePasskey(options);
    const arg = credentialsGet.mock.calls[0]?.[0] as {
      publicKey: {
        challenge: ArrayBuffer;
        timeout: number;
        rpId: string;
        allowCredentials: Array<{ id: ArrayBuffer; type: string; transports?: string[] }>;
        userVerification: string;
      };
    };
    expect(bytesOf(arg.publicKey.challenge)).toEqual([1, 2, 3]);
    expect(arg.publicKey.timeout).toBe(540000);
    expect(arg.publicKey.rpId).toBe("farel.is-a.dev");
    expect(arg.publicKey.userVerification).toBe("required");
    expect(bytesOf(arg.publicKey.allowCredentials[0]!.id)).toEqual([9, 9]);
    expect(arg.publicKey.allowCredentials[0]?.transports).toEqual(["internal"]);
    expect(bytesOf(arg.publicKey.allowCredentials[1]!.id)).toEqual([7]);
    expect(arg.publicKey.allowCredentials[1]?.transports).toBeUndefined();

    expect(out.id).toBe("cred-1");
    expect(out.rawId).toBe(toBase64URL(new TextEncoder().encode("raw-id")));
    expect(out.response.clientDataJSON).toBe(toBase64URL(new TextEncoder().encode("client-data")));
    expect(out.response.signature).toBe(toBase64URL(new TextEncoder().encode("sig")));
    expect(out.response).not.toHaveProperty("userHandle");
    expect(out.clientExtensionResults).toEqual({});
    expect(out.type).toBe("public-key");
  });

  it("includes userHandle only when the authenticator returns one", async () => {
    credentialsGet.mockResolvedValue(
      fakeCredential({ userHandle: new TextEncoder().encode("user-42").buffer as ArrayBuffer }),
    );
    const out = await authenticatePasskey(options);
    expect(out.response.userHandle).toBe(toBase64URL(new TextEncoder().encode("user-42")));
  });

  it("throws a cancellation error when the credential is null", async () => {
    credentialsGet.mockResolvedValue(null);
    await expect(authenticatePasskey(options)).rejects.toThrow("Passkey sign-in was cancelled");
  });

  it("spreads mediation and signal only when provided", async () => {
    credentialsGet.mockResolvedValue(fakeCredential());
    await authenticatePasskey(options);
    let arg = credentialsGet.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg).not.toHaveProperty("mediation");
    expect(arg).not.toHaveProperty("signal");

    const signal = new AbortController().signal;
    await authenticatePasskey(options, { mediation: "conditional", signal });
    arg = credentialsGet.mock.calls[1]?.[0] as Record<string, unknown>;
    expect(arg.mediation).toBe("conditional");
    expect(arg.signal).toBe(signal);
  });

  it("propagates credential errors", async () => {
    credentialsGet.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    await expect(authenticatePasskey(options)).rejects.toThrow(/denied/);
  });
});

describe("isPasskeyCancelled", () => {
  it("matches DOMException NotAllowedError and AbortError only", () => {
    expect(isPasskeyCancelled(new DOMException("x", "NotAllowedError"))).toBe(true);
    expect(isPasskeyCancelled(new DOMException("x", "AbortError"))).toBe(true);
    expect(isPasskeyCancelled(new DOMException("x", "SecurityError"))).toBe(false);
    const plain = new Error("x");
    plain.name = "NotAllowedError";
    expect(isPasskeyCancelled(plain)).toBe(false);
    expect(isPasskeyCancelled(null)).toBe(false);
    expect(isPasskeyCancelled("NotAllowedError")).toBe(false);
    expect(isPasskeyCancelled(undefined)).toBe(false);
  });
});
