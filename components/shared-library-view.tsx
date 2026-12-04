"use client";

import * as React from "react";
import { ExternalLink, Search, X } from "lucide-react";
import { BayerDitherStrip, DitherPlateArt } from "@/components/dither-primitives";
import { DitherRule, PixelEmptyShelf } from "@/components/pixel-art";
import { ToolBanner } from "@/components/tool-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface SharedLibraryTool {
  id: string;
  name: string;
  url: string;
  domain: string;
  summary: string | null;
  screenshotUrl: string | null;
}

export function SharedLibraryView({ tools }: { tools: SharedLibraryTool[] }) {
  const [query, setQuery] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  const trimmed = query.trim().toLowerCase();
  const filteredTools = React.useMemo(() => {
    if (!trimmed) return tools;
    return tools.filter(
      (tool) =>
        tool.name.toLowerCase().includes(trimmed) ||
        tool.domain.toLowerCase().includes(trimmed) ||
        (tool.summary?.toLowerCase().includes(trimmed) ?? false)
    );
  }, [tools, trimmed]);

  return (
    <main className="mx-auto flex w-full max-w-[1160px] flex-1 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-8">
      {/* Cyanotype Hero Plate */}
      <section
        aria-labelledby="shared-library-title"
        className="field-plate overflow-hidden rounded-[12px] lg:grid lg:grid-cols-[minmax(0,232px)_minmax(0,1fr)]"
      >
        <DitherPlateArt
          seed="toolbox-shared-library"
          cols={112}
          rows={14}
          framed={false}
          className="h-[48px] sm:h-[60px] w-full border-b border-border lg:hidden"
        />
        <div className="relative hidden lg:block border-r border-border">
          <DitherPlateArt
            seed="toolbox-shared-library"
            className="absolute inset-0 h-full w-full"
          />
        </div>

        <div className="flex min-w-0 flex-col justify-between gap-4 p-4 sm:p-6 lg:px-8 lg:py-7">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="brand" className="font-mono text-[10.5px]">
                公开工具库
              </Badge>
              <span className="font-mono text-[11.5px] tabular-nums text-muted-foreground">
                {trimmed
                  ? `匹配 ${filteredTools.length} / ${tools.length} 个工具`
                  : `共 ${tools.length} 个工具`}
              </span>
            </div>
            <h1
              id="shared-library-title"
              className="font-editorial text-[26px] sm:text-[34px] font-medium leading-[1.06] tracking-[-0.025em] text-foreground"
            >
              分享的工具库
            </h1>
            <BayerDitherStrip
              cols={52}
              rows={3}
              direction="ltr"
              className="h-[5px] max-w-[300px]"
            />
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              公开只读合集，随分享者的工具库自动同步更新。
            </p>
          </div>

          {tools.length > 0 && (
            <div className="search-composer flex items-center gap-2 rounded-[9px] px-3 py-2 max-w-[520px]">
              <Search
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-muted-foreground/80"
              />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选工具名称、域名或简介…"
                aria-label="筛选分享的工具库"
                className="min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground placeholder:text-muted-foreground/75 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  aria-label="清空筛选"
                  className="touch-hit rounded-[5px] p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Tool Grid / Empty States */}
      {tools.length === 0 ? (
        <div className="field-plate flex flex-col items-center justify-center rounded-[12px] px-6 py-14 text-center">
          <PixelEmptyShelf className="mb-4 h-12 w-20" />
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
            暂时没有可查看的工具
          </h2>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            分享者添加公开工具后，会自动显示在这里。
          </p>
        </div>
      ) : filteredTools.length === 0 ? (
        <div className="field-plate flex flex-col items-center justify-center rounded-[12px] px-6 py-12 text-center">
          <PixelEmptyShelf className="mb-4 h-12 w-20" />
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
            未找到「{query.trim()}」
          </h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
          >
            查看全部工具
          </Button>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredTools.map((tool) => (
            <li key={tool.id} className="min-w-0">
              <article className="relative isolate linear-card linear-card-interactive group flex h-full flex-col overflow-hidden rounded-[10px]">
                <a
                  href={tool.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`打开 ${tool.name}（${tool.domain}）`}
                  className="block after:absolute after:inset-0 after:z-[1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand)]"
                >
                  <ToolBanner
                    name={tool.name}
                    domain={tool.domain}
                    screenshotUrl={tool.screenshotUrl}
                    canonicalUrl={tool.url}
                    showTitleOverlay={false}
                  />
                </a>

                <div className="flex flex-1 flex-col gap-1.5 px-4 py-3">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <h2
                      title={tool.name}
                      className="min-w-0 flex-1 truncate font-editorial text-[19px] font-medium leading-tight tracking-[-0.02em] text-foreground transition-colors group-hover:text-[var(--brand-ink)]"
                    >
                      {tool.name}
                    </h2>
                    <ExternalLink
                      aria-hidden="true"
                      className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground/70 transition-colors group-hover:text-[var(--brand-ink)]"
                    />
                  </div>

                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    {tool.domain}
                  </p>

                  {tool.summary && (
                    <p className="line-clamp-2 break-words pt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
                      {tool.summary}
                    </p>
                  )}
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}

      {/* Quiet Provenance Footer */}
      <footer className="mt-auto space-y-2.5 pt-2 pb-4">
        <DitherRule />
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          仅包含公开工具链接与简介，不包含分享者的个人笔记，内容随工具库实时更新。
        </p>
      </footer>
    </main>
  );
}
