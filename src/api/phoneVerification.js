// Keep request secrets in component memory; never persist them in browser storage.
export function createRequesterToken() {
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function normalizePhone(phone) {
  return (phone || "").replace(/[\s-]/g, "");
}
