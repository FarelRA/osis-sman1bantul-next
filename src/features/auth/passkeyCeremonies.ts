/**
 * Browser WebAuthn ceremonies for the multi-origin passkey flow
 * (convex/passkeyMultiOrigin.ts): decode the server's wire options
 * (base64url), run navigator.credentials, and encode the response back
 * into the exact JSON shape the finish mutations accept.
 */

export interface WireCredentialDescriptor {
  id: string;
  type: "public-key";
  transports?: string[];
}

export interface WireRequestOptions {
  challenge: string;
  timeout: number;
  rpId: string;
  allowCredentials: WireCredentialDescriptor[];
  userVerification: "required";
}

export interface AuthenticationResponseWire {
  id: string;
  rawId: string;
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle?: string;
  };
  clientExtensionResults: Record<string, never>;
  type: "public-key";
}

export function fromBase64URL(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export function toBase64URL(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < view.length; i += CHUNK) {
    binary += String.fromCharCode(...view.subarray(i, i + CHUNK));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function descriptors(list: WireCredentialDescriptor[]) {
  return list.map((c) => ({
    id: fromBase64URL(c.id),
    type: "public-key" as const,
    transports: c.transports as AuthenticatorTransport[] | undefined,
  }));
}

export async function authenticatePasskey(
  options: WireRequestOptions,
  opts?: { mediation?: "conditional"; signal?: AbortSignal },
): Promise<AuthenticationResponseWire> {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: fromBase64URL(options.challenge),
      timeout: options.timeout,
      rpId: options.rpId,
      allowCredentials: descriptors(options.allowCredentials),
      userVerification: options.userVerification,
    },
    ...(opts?.mediation ? { mediation: opts.mediation } : {}),
    ...(opts?.signal ? { signal: opts.signal } : {}),
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("Passkey sign-in was cancelled");
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: toBase64URL(credential.rawId),
    response: {
      clientDataJSON: toBase64URL(response.clientDataJSON),
      authenticatorData: toBase64URL(response.authenticatorData),
      signature: toBase64URL(response.signature),
      ...(response.userHandle
        ? { userHandle: toBase64URL(response.userHandle) }
        : {}),
    },
    clientExtensionResults: {},
    type: "public-key",
  };
}

export function isPasskeyCancelled(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === "NotAllowedError" || error.name === "AbortError")
  );
}
