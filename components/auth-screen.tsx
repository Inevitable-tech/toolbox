"use client";

import * as React from "react";
import { signIn } from "next-auth/react";
import { ArrowRight } from "lucide-react";
import { BayerDitherStrip, DitherAuthPlate } from "@/components/dither-primitives";
import { PixelToolboxMark } from "@/components/pixel-art";
import { Button } from "@/components/ui/button";

export function AuthScreen() {
  const handleSignIn = () => {
    void signIn("google", { callbackUrl: window.location.href });
  };

  return (
    <main className="min-h-dvh dither-canvas-bg flex flex-col justify-center px-4 py-10 sm:px-6 sm:py-16">
      <div className="mx-auto w-full max-w-[760px]">
        <div className="field-plate overflow-hidden rounded-[12px] bg-card">
          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Left / Top: Real 4x4 Bayer Ordered Dither Plate */}
            <div className="relative md:col-span-5 border-b md:border-b-0 md:border-r border-border">
              <DitherAuthPlate className="h-[190px] sm:h-[220px] md:h-full md:min-h-[380px] w-full" />
              <div className="pointer-events-none absolute left-5 top-5 flex h-9 w-9 items-center justify-center rounded-[7px] border border-foreground/20 bg-card/95 shadow-[0_2px_0_rgba(19,18,16,0.08)]">
                <PixelToolboxMark className="h-5 w-5 text-foreground" />
              </div>
            </div>

            {/* Right / Bottom: Editorial Title Plate & Sign-In */}
            <div className="md:col-span-7 flex flex-col justify-between p-6 sm:p-8 md:p-10 gap-8">
              <div className="space-y-5">
                <div className="space-y-2.5">
                  <h1 className="font-editorial text-[34px] sm:text-[40px] font-medium leading-[1.06] tracking-[-0.025em] text-foreground">
                    Toolbox
                  </h1>
                  <p className="text-[14.5px] leading-[1.65] text-muted-foreground max-w-[36ch]">
                    个人软件档案库，集中收纳常用工具网址、私有笔记、社区评价与产品更新记录。
                  </p>
                </div>

                <BayerDitherStrip cols={52} rows={3} direction="ltr" className="h-[6px]" />

                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 pt-1 text-[12.5px]">
                  <div>
                    <dt className="font-mono text-[11px] text-muted-foreground">归档与检索</dt>
                    <dd className="mt-0.5 font-medium text-foreground">网址收藏 · 本地索引</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] text-muted-foreground">追踪维度</dt>
                    <dd className="mt-0.5 font-medium text-foreground">社区评价 · 更新日志</dd>
                  </div>
                </dl>
              </div>

              <div className="space-y-3.5 pt-2 border-t border-border">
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
                    <span>使用 Google 账号登录</span>
                  </span>
                  <ArrowRight className="h-4 w-4 opacity-80" />
                </Button>

                <p className="text-[12px] leading-relaxed text-muted-foreground">
                  工具目录、个人笔记与离线缓存均按登录账号独立保存。
                </p>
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
