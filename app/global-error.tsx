"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { Sentry.captureException(error); }, [error]);
  return <html lang="zh-CN"><body><main>
    <h1>Toolbox 暂时无法打开</h1>
    <button type="button" onClick={reset}>重试</button>
  </main></body></html>;
}
