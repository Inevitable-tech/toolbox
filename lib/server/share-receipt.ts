import { randomUUID } from "node:crypto";
import { SHARE_RECEIPT_KEY } from "../received-link.ts";

export function shareReceiptResponse(request: Request, fragment: URLSearchParams) {
  const site = request.headers.get("sec-fetch-site");
  const destination = request.headers.get("sec-fetch-dest");
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (
    (site !== "none" && site !== "same-origin") ||
    request.headers.get("sec-fetch-mode") !== "navigate" ||
    // Chrome reports `empty` when the service worker forwards the navigation.
    (destination !== "document" && destination !== "empty")
  ) {
    headers.set("Location", "/#receive=" + fragment);
    return new Response(null, { status: 303, headers });
  }

  const receipt = randomUUID();
  fragment.set("receipt", receipt);
  const hash = JSON.stringify("#receive=" + fragment);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Content-Security-Policy", `default-src 'none'; script-src 'nonce-${receipt}'; frame-ancestors 'none'`);
  // Only a top-level share POST can authorize the matching hash in this tab.
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Toolbox</title><script nonce="${receipt}">` +
    `const hash=${hash};try{sessionStorage.setItem(${JSON.stringify(SHARE_RECEIPT_KEY)},hash)}catch{}location.replace('/'+hash)</script>`,
    { headers },
  );
}
