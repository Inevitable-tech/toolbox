// The in-app official website preview only frames public https pages from
// another origin. Anything else keeps the native external link behaviour.
export function previewableSiteUrl(href: string | null | undefined, appOrigin: string): string | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (url.origin === appOrigin) return null;
  return url.href;
}

/** Search param that keeps the preview in history so back/close return to the detail. */
export const SITE_PREVIEW_PARAM = "preview";
export const SITE_PREVIEW_VALUE = "site";

/** Mobile layouts only; desktop keeps opening the official site in a new tab. */
export const SITE_PREVIEW_MEDIA = "(max-width: 767px)";
