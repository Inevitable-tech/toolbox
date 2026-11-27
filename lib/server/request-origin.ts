import { CANONICAL_PRODUCTION_ORIGIN, LEGACY_PRODUCTION_ORIGIN } from "../toolbox-origins.ts";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isTrustedOwnerRequest(
  req: Request,
  authUrl = process.env.NEXTAUTH_URL
): boolean {
  const host = req.headers.get("host")?.toLowerCase();
  if (!host) return false;

  let expectedOrigin: string | undefined;
  if (authUrl) {
    const canonical = URL.parse(authUrl);
    if (canonical?.host === host) {
      expectedOrigin = canonical.origin;
    } else if (
      canonical?.origin === CANONICAL_PRODUCTION_ORIGIN &&
      host === new URL(LEGACY_PRODUCTION_ORIGIN).host
    ) {
      expectedOrigin = LEGACY_PRODUCTION_ORIGIN;
    }
  } else {
    // Support local development and reject unknown hosts without configuration.
    const local = URL.parse(`${new URL(req.url).protocol}//${host}`);
    if (local?.host === host && LOOPBACK_HOSTS.has(local.hostname)) {
      expectedOrigin = local.origin;
    }
  }

  if (!expectedOrigin) return false;
  return req.method === "GET" || req.method === "HEAD" ||
    req.headers.get("origin") === expectedOrigin;
}
