import { canonicalizeUrl } from "../url-parser.ts";

export function isPublicTarget(value: string): boolean {
  const url = URL.parse(value);
  if (!url || url.search || url.hash || !canonicalizeUrl(value).valid) return false;

  try {
    const path = decodeURIComponent(url.pathname);
    return !/(?:^|\/)(?:invite|share|token|auth|reset|join|magic|callback)(?:\/|$)|[a-zA-Z0-9_-]{32,}/i.test(path);
  } catch {
    return false;
  }
}
