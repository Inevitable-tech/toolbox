import type { Event } from "@sentry/nextjs";

export const privateDataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  genAI: { inputs: false, outputs: false },
};

export function safeUrl(value: string) {
  try {
    const url = new URL(value, "https://tool.inevitable.tech");
    const path = url.pathname
      .replace(/^\/share\/[^/]+/, "/share/[token]")
      .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, "[id]");
    return url.hostname === "tool.inevitable.tech" ? path : url.origin;
  } catch {
    return "[url]";
  }
}

export function scrubEvent<T extends Event>(event: T): T {
  if (event.request) {
    event.request = {
      method: event.request.method,
      url: event.request.url ? safeUrl(event.request.url) : undefined,
    };
  }
  delete event.user;
  delete event.extra;
  for (const item of event.exception?.values ?? []) {
    if (item.type === "PostgresError") item.value = "Database operation failed";
    else if (item.value) item.value = item.value.replace(/https?:\/\/[^\s"'<>]+/gi, safeUrl);
  }
  event.breadcrumbs = event.breadcrumbs?.map(({ category, type, level, timestamp }) => ({
    category, type, level, timestamp,
  }));
  return event;
}
