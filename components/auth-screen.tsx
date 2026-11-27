"use client";

import * as React from "react";
import { signIn } from "next-auth/react";
import { ArrowRight } from "lucide-react";
import { BayerDitherStrip, DitherAuthPlate } from "@/components/dither-primitives";
import { PixelToolboxMark } from "@/components/pixel-art";
import { Button } from "@/components/ui/button";
import { LEGACY_PRODUCTION_ORIGIN } from "@/lib/toolbox-origins";

export function AuthScreen() {
  const handleSignIn = () => {
    if (window.location.origin === LEGACY_PRODUCTION_ORIGIN) {
      // Start OAuth where its state cookie will be read on callback.
      window.location.assign("/api/auth/signin/google");
      return;
    }
    void signIn("google", { callbackUrl: window.location.href });
  };

  return (
    <main className="min-h-dvh dither-canvas-bg flex flex-col justify-center px-4 py-10 sm:px-6 sm:py-16">
      <div className="mx-auto w-full max-w-[700px]">
        <div className="field-plate overflow-hidden rounded-[12px] bg-card">
          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Left / Top: Cyanotype 4x4 Bayer Ordered Dither Plate */}
            <div className="relative md:col-span-5 border-b md:border-b-0 md:border-r border-border">
              <DitherAuthPlate className="h-[180px] sm:h-[210px] md:h-full md:min-h-[320px] w-full" />
              <div className="pointer-events-none absolute left-5 top-5 flex h-9 w-9 items-center justify-center rounded-[7px] border border-foreground/20 bg-card/95 shadow-[0_2px_0_rgba(15,23,38,0.08)]">
                <PixelToolboxMark className="h-5 w-5 text-foreground" />
              </div>
            </div>

            {/* Right / Bottom: Minimal Title Plate & Sign-In */}
            <div className="md:col-span-7 flex flex-col justify-between p-6 sm:p-8 md:p-9 gap-7">
              <div className="space-y-4">
                <div className="space-y-2">
                  <h1 className="font-editorial text-[34px] sm:text-[38px] font-medium leading-[1.06] tracking-[-0.025em] text-foreground">
                    Toolbox
                  </h1>
                  <p className="text-[14px] leading-relaxed text-muted-foreground">
                    个人工具档案与更新追踪
                  </p>
                </div>

                <BayerDitherStrip cols={52} rows={3} direction="ltr" className="h-[5px]" />
              </div>

              <div className="pt-2">
                <Button
                  type="button"
                  variant="default"
                  size="lg"
                  onClick={handleSignIn}
                  className="w-full h-11 justify-between px-4 text-[14px]"
                >
                  <span className="flex items-center gap-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
                      <GoogleGlyph />
                    </span>
                    <span>使用 Google 登录</span>
                  </span>
                  <ArrowRight className="h-4 w-4 opacity-80" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function GoogleGlyph() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.26-.96 2.33-2.04 3.05l3.3 2.56c1.93-1.78 3.04-4.4 3.04-7.51 0-.72-.06-1.42-.18-2.09H12z"
      />
      <path
        fill="#4285F4"
        d="M12 22c2.7 0 4.96-.9 6.62-2.43l-3.3-2.56c-.91.61-2.08.97-3.32.97-2.55 0-4.72-1.72-5.49-4.04H3.1v2.64C4.75 19.86 8.11 22 12 22z"
      />
      <path
        fill="#FBBC05"
        d="M6.51 13.94A5.99 5.99 0 0 1 6.2 12c0-.67.12-1.33.31-1.94V7.42H3.1A9.99 9.99 0 0 0 2 12c0 1.61.39 3.13 1.1 4.58l3.41-2.64z"
      />
      <path
        fill="#34A853"
        d="M12 6.02c1.47 0 2.79.51 3.83 1.5l2.87-2.87C16.95 3.02 14.7 2 12 2 8.11 2 4.75 4.14 3.1 7.42l3.41 2.64C7.28 7.74 9.45 6.02 12 6.02z"
      />
    </svg>
  );
}
