import * as Sentry from "@sentry/nextjs";
import { safeUrl, scrubEvent, privateDataCollection } from "./lib/observability/sentry";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  const recordReplay = !location.hash.startsWith("#receive=") && !location.pathname.startsWith("/share/");
  Sentry.init({
    dsn,
    dataCollection: privateDataCollection,
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1,
    beforeSend: scrubEvent,
    integrations: recordReplay ? [
      Sentry.replayIntegration({
        maskAllText: true,
        maskAllInputs: true,
        blockAllMedia: true,
        maskAttributes: ["title", "placeholder", "aria-label", "value", "href"],
        networkCaptureBodies: false,
        beforeAddRecordingEvent(event) {
          if (event.data.tag === "breadcrumb" && event.data.payload.category === "console") return null;
          if (event.data.tag !== "options") {
            const detail = event.data.payload.data as Record<string, unknown> | undefined;
            for (const key of ["url", "from", "to"]) {
              const value = detail?.[key];
              if (typeof value === "string") detail![key] = safeUrl(value);
            }
          }
          if (event.data.tag === "performanceSpan" && /^(?:https?:|\/)/.test(event.data.payload.description)) {
            event.data.payload.description = safeUrl(event.data.payload.description);
          }
          return event;
        },
      }),
    ] : [],
  });
  Sentry.addEventProcessor(event => {
    if (event.type === "replay_event") {
      const replay = event as typeof event & { urls?: string[] };
      if (replay.urls) replay.urls = replay.urls.map(safeUrl);
    }
    return scrubEvent(event);
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
