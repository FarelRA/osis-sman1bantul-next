/**
 * TEST-ONLY stub for password-hash-wasm (argon2id/scrypt).
 * convex-test cannot load the WASM glue ("Cannot find package 'wbg'"), so
 * Vitest aliases both subpaths here. Semantics preserved within a test run:
 * hashPassword/verifyPassword are consistent inverses. Production Convex
 * runtime uses the real argon2id WASM. Never alias this outside tests.
 */
async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function hashPassword(password: string): Promise<string> {
  return `$stub-sha256$${await sha256Hex(`test-pepper:${password}`)}`;
}

export async function verifyPassword(
  password: string,
  phc: string,
): Promise<boolean> {
  if (phc.startsWith("$stub-sha256$")) {
    return phc === (await hashPassword(password));
  }
  // Legacy scrypt hashes never appear in tests, so always reject.
  return false;
}
