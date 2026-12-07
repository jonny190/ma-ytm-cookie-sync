// SHA-256 hex digest of the cookie string, used to decide whether anything
// changed since the last successful push. Only the hash is stored, never the
// cookie string itself.

export async function sha256Hex(text, subtle = globalThis.crypto?.subtle) {
  if (!subtle) throw new Error("WebCrypto is not available");
  const data = new TextEncoder().encode(String(text));
  const digest = await subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * @param {{currentHash: string, lastHash?: string|null, force?: boolean}} input
 * @returns {{sync: boolean, reason: string}}
 */
export function decideSync({ currentHash, lastHash, force = false }) {
  if (force) return { sync: true, reason: "forced" };
  if (!lastHash) return { sync: true, reason: "no previous push" };
  if (currentHash !== lastHash) return { sync: true, reason: "cookies changed" };
  return { sync: false, reason: "cookies unchanged since last push" };
}
