import { canonicalizeUrl } from "./url-parser.ts";

export const SHARE_RECEIPT_KEY = "toolbox:share-receipt";

export function consumeShareReceipt(hash: string, storage: Pick<Storage, "getItem" | "removeItem">) {
  if (storage.getItem(SHARE_RECEIPT_KEY) !== hash) return false;
  storage.removeItem(SHARE_RECEIPT_KEY);
  return true;
}

export function receivedLink(hash: string) {
  if (!hash.startsWith("#receive=")) return undefined;
  const fields = new URLSearchParams(hash.slice(9));
  for (const key of ["url", "text", "title"]) {
    const value = fields.get(key)?.trim();
    if (!value) continue;
    for (const possible of [value, ...(value.match(/https?:\/\/[^\s<>"，。]+/gi) ?? [])]) {
      const parsed = canonicalizeUrl(possible);
      if (parsed.valid) return parsed.canonicalUrl;
    }
  }
  return null;
}
