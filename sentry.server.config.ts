import * as Sentry from "@sentry/nextjs";
import { scrubEvent, privateDataCollection } from "./lib/observability/sentry";

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    dataCollection: privateDataCollection,
    beforeSend: scrubEvent,
  });
}
