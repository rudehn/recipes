/**
 * The id a send is stored under, made once for each review the shopper opens.
 *
 * `crypto.randomUUID` exists only in a secure context, and this app is also
 * reached over plain http on a LAN, where it is undefined. `getRandomValues`
 * is there in both, so it is the fallback rather than a lesser id: the server
 * only needs it to be a version 4 UUID that nothing else has used.
 */
export function newSendId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  // Version 4, and the variant bits RFC 4122 asks for.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
