"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, Compass, Plus, LogOut, RefreshCw } from "lucide-react";
import { AuthScreen } from "@/components/auth-screen";
import { PixelStatusDot, PixelToolboxMark } from "@/components/pixel-art";
import { ClipboardOffer } from "@/components/clipboard-offer";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ToolGridLoading } from "@/components/tool-card";
import { ToolDetailSkeleton } from "@/components/tool-detail-skeleton";
import { FeedLoading } from "@/components/feed-loading";
import { Skeleton } from "@/components/ui/skeleton";
import { deriveLibraryCapacity } from "@/lib/share-ui";
import { cn, formatRelativeZhTime } from "@/lib/utils";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    user,
    saveLimit,
    accountEpoch,
    authLoading,
    isOnline,
    tools,
    syncMeta,
    pendingImports,
    refreshCatalog,
    checkUnsyncedBeforeSignOut,
    performSignOut,
  } = useToolbox();

  const clipboard = React.useRef<{ readClipboard(): void }>(null);
  const [signOutDialogOpen, setSignOutDialogOpen] = React.useState(false);
  const [unsyncedCounts, setUnsyncedCounts] = React.useState({
    pendingImports: 0,
    noteDrafts: 0,
  });
  const [signingOut, setSigningOut] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);

  const handleRequestSignOut = async () => {
    const counts = await checkUnsyncedBeforeSignOut();
    if (counts.pendingImports > 0 || counts.noteDrafts > 0) {
      setUnsyncedCounts(counts);
      setSignOutDialogOpen(true);
      return;
    }
    setSigningOut(true);
    await performSignOut();
    setSigningOut(false);
  };

  const handleConfirmSignOut = async () => {
    setSigningOut(true);
    setSignOutDialogOpen(false);
    await performSignOut();
    setSigningOut(false);
  };

  const handleManualRefresh = async () => {
    if (!isOnline || refreshing) return;
    setRefreshing(true);
    await refreshCatalog();
    setRefreshing(false);
  };

  if (pathname.startsWith("/share/")) return <>{children}</>;
  if (authLoading) {
    return (
      <div className="min-h-dvh dither-canvas-top">
        <div className="sticky top-0 z-30 h-[55px] border-b border-border bg-background/92 px-3 sm:px-6">
          <div className="mx-auto flex h-full max-w-[1160px] items-center justify-between">
            <div className="flex items-center gap-3">
              <Skeleton className="h-7 w-7 rounded-[6px]" />
              <Skeleton className="h-4 w-20" />
            </div>
            <Skeleton className="h-7 w-28 rounded-[6px]" />
          </div>
        </div>
        <main className="mx-auto w-full max-w-[1160px] space-y-5 px-4 py-6 sm:px-6 sm:py-8">
          {pathname.startsWith("/tools/") ? <ToolDetailSkeleton /> :
            pathname === "/feed" ? <FeedLoading /> :
            pathname === "/nav" ? (
              <div className="mx-auto max-w-[840px] space-y-5">
                <Skeleton className="h-7 w-16" />
                <div className="space-y-3"><Skeleton className="h-8 w-20" /><Skeleton className="h-[5px] w-full" /></div>
                <div className="grid gap-3 sm:grid-cols-3">
                  {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-[70px] w-full rounded-[10px]" />)}
                </div>
              </div>
            ) : (
              <>
                <Skeleton className="h-[252px] w-full rounded-[12px] sm:h-[278px] lg:h-[228px]" />
                <div className="grid gap-2.5"><Skeleton className="h-8 w-full" /><div className="h-5" /></div>
                <ToolGridLoading />
              </>
            )}
        </main>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const isHomeActive = pathname === "/" || pathname.startsWith("/tools/");
  const isFeedActive = pathname === "/feed";

  // Sync status copy per PRD
  let statusTone: "online" | "offline" | "syncing" | "warning" = "online";
  let statusText = "已可离线使用";
  let statusDetail = syncMeta?.lastSyncedAt
    ? `上次同步：${formatRelativeZhTime(syncMeta.lastSyncedAt)}`
    : "";

  if (!isOnline) {
    statusTone = "offline";
    statusText = "离线模式";
    statusDetail = syncMeta?.lastSyncedAt
      ? `缓存于 ${formatRelativeZhTime(syncMeta.lastSyncedAt)}`
      : "";
  } else if (syncMeta?.status === "syncing" || refreshing) {
    statusTone = "syncing";
    statusText = "正在同步";
    statusDetail = "正在更新本地工具目录";
  } else if (syncMeta?.status === "partial") {
    statusTone = "warning";
    statusText = `已缓存 ${syncMeta.cachedCount} 项（同步中断）`;
    statusDetail = "部分工具未缓存";
  } else if (syncMeta?.status === "error" && !syncMeta.lastSyncedAt) {
    statusTone = "warning";
    statusText = "同步未完成";
    statusDetail = syncMeta.lastError ?? "点击右侧按钮重试";
  } else if (syncMeta?.lastSyncedAt) {
    statusTone = "online";
    statusText = "已可离线使用";
    statusDetail = `上次同步 ${formatRelativeZhTime(syncMeta.lastSyncedAt)}`;
  }

  const userInitial = (user.name || user.email || "U").slice(0, 1).toUpperCase();
  const savedToolCount = tools.filter((t) => !t.offlinePending).length;
  const capacity = deriveLibraryCapacity(saveLimit, savedToolCount);
  const showHeaderStatus =
    !isOnline ||
    syncMeta?.status === "syncing" ||
    refreshing ||
    syncMeta?.status === "partial" ||
    (syncMeta?.status === "error" && !syncMeta.lastSyncedAt) ||
    pendingImports.length > 0;

  return (
    <div className="min-h-dvh flex flex-col dither-canvas-top">
      {/* Cyanotype Field Guide Masthead */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-strong)]/80 bg-background/92 backdrop-blur-md">
        <div className="mx-auto flex h-[54px] max-w-[1160px] items-center justify-between gap-2 sm:gap-3 px-3 sm:px-6">
          {/* Left: Wordmark Stamp + Dual-Page Switcher */}
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <Link
              href="/"
              className="group flex items-center gap-1.5 sm:gap-2 text-foreground shrink-0"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-foreground/20 bg-card shadow-[0_1px_0_rgba(15,23,38,0.08)] transition-colors group-hover:border-[var(--brand)]">
                <PixelToolboxMark className="h-5 w-5" />
              </span>
              <span className="sr-only font-editorial text-[16.5px] font-medium leading-none tracking-[-0.02em] min-[350px]:not-sr-only sm:text-[18.5px]">
                Toolbox
              </span>
            </Link>

            <span
              aria-hidden="true"
              className="hidden sm:block h-4 w-px bg-[var(--border-strong)]/70"
            />

            <nav
              aria-label="主导航"
              className="flex items-center gap-0.5 sm:gap-1 rounded-[8px] border border-border bg-[var(--surface-well)]/85 p-0.5 shrink-0"
            >
              <Link
                href="/"
                aria-current={isHomeActive ? "page" : undefined}
                className={cn(
                  "touch-hit flex items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-[6px] px-2 sm:px-2.5 py-1 text-[12px] sm:text-[12.5px] font-medium transition-all",
                  isHomeActive
                    ? "bg-card text-foreground border border-border/90 shadow-[0_1px_0_rgba(15,23,38,0.06)]"
                    : "border border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("h-1.5 w-1.5 shrink-0 rounded-[1px] bg-[var(--brand)]", !isHomeActive && "invisible")}
                />
                <span>工具库</span>
                <span className="min-w-[4ch] text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                  {tools.length}
                </span>
              </Link>
              <Link
                href="/feed"
                aria-current={isFeedActive ? "page" : undefined}
                className={cn(
                  "touch-hit flex items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-[6px] px-2 sm:px-2.5 py-1 text-[12px] sm:text-[12.5px] font-medium transition-all",
                  isFeedActive
                    ? "bg-card text-foreground border border-border/90 shadow-[0_1px_0_rgba(15,23,38,0.06)]"
                    : "border border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("h-1.5 w-1.5 shrink-0 rounded-[1px] bg-[var(--brand)]", !isFeedActive && "invisible")}
                />
                <span>动态流</span>
              </Link>
            </nav>
          </div>

          {/* Right: Attention-Only Sync Chip + Refresh + Account Menu */}
          <div className="relative flex items-center gap-1.5 sm:gap-2 shrink-0">
            {showHeaderStatus && (
              <div
                title={statusDetail || statusText}
                role="status" className="absolute right-full mr-2 hidden max-w-[clamp(8rem,24vw,20rem)] items-center gap-1.5 whitespace-nowrap sm:flex rounded-[7px] border border-border bg-card/90 px-2.5 py-1 text-[11.5px] text-muted-foreground"
              >
                <PixelStatusDot tone={statusTone} className="h-2 w-2" />
                <span className="truncate font-medium text-foreground/85">{statusText}</span>
                {pendingImports.length > 0 && (
                  <span className="rounded-[4px] border border-[var(--brand-border)] bg-[var(--brand-soft)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--brand-ink)] tabular-nums">
                    {pendingImports.length} 待同步
                  </span>
                )}
              </div>
            )}

            <Button type="button" variant="ghost" size="icon" className="touch-hit h-8 w-8 text-[var(--brand-ink)]" aria-label="添加网站" title="添加网站" onClick={() => clipboard.current?.readClipboard()}><Plus className="h-4 w-4" /></Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleManualRefresh}
              disabled={!isOnline || refreshing || syncMeta?.status === "syncing"}
              aria-hidden={!isOnline || undefined}
              title={statusDetail ? `同步工具库（${statusDetail}）` : "同步工具库"}
              className={cn("touch-hit hidden h-8 w-8 text-muted-foreground hover:text-foreground min-[390px]:inline-flex", !isOnline && "invisible")}
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  (refreshing || syncMeta?.status === "syncing") && "animate-spin"
                )}
              />
              <span className="sr-only">同步工具库</span>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="账号菜单"
                  className="touch-hit flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-[var(--border-strong)] bg-card text-[12px] font-semibold text-foreground shadow-[0_1px_0_rgba(15,23,38,0.06)] transition-colors hover:border-[var(--brand)] cursor-pointer"
                >
                  {user.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={user.image}
                      alt={user.name ?? "用户头像"}
                      className="h-full w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span>{userInitial}</span>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-0.5">
                    <span className="text-[13px] font-medium text-foreground truncate">
                      {user.name ?? "个人账号"}
                    </span>
                    {user.email && (
                      <span className="text-[11.5px] text-muted-foreground truncate font-mono">
                        {user.email}
                      </span>
                    )}
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="px-2.5 py-1.5 text-[11.5px] text-muted-foreground flex items-center gap-1.5">
                  <PixelStatusDot tone={statusTone} className="h-2 w-2" />
                  <span>{statusText}</span>
                  {syncMeta?.lastSyncedAt && isOnline && syncMeta.status === "complete" && (
                    <span className="font-mono text-[10.5px] opacity-80">
                      · {formatRelativeZhTime(syncMeta.lastSyncedAt)}
                    </span>
                  )}
                </div>
                {capacity && (
                  <div className="px-2.5 py-1.5 space-y-1.5 border-t border-border/60">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="text-muted-foreground">免费账号收藏容量</span>
                      <span
                        className={cn(
                          "font-mono text-[11px] font-medium tabular-nums",
                          capacity.level === "limit"
                            ? "text-[var(--negative)]"
                            : capacity.level === "warning"
                              ? "text-[var(--warning)]"
                              : "text-foreground/85"
                        )}
                      >
                        {capacity.used} / {capacity.limit}
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      className="h-[3px] w-full overflow-hidden rounded-full bg-foreground/[0.08]"
                    >
                      <div
                        className={cn(
                          "h-full transition-all",
                          capacity.level === "limit"
                            ? "bg-[var(--negative)]"
                            : capacity.level === "warning"
                              ? "bg-[var(--warning)]"
                              : "bg-[var(--brand)]"
                        )}
                        style={{ width: `${Math.round(capacity.ratio * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
                <DropdownMenuItem onSelect={() => clipboard.current?.readClipboard()}>
                  <Plus className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>添加网站</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={handleManualRefresh}
                  disabled={!isOnline}
                >
                  <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>同步工具库</span>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/nav">
                    <Compass className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>导航</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={handleRequestSignOut}
                  disabled={signingOut}
                  className="text-destructive focus:text-destructive"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{signingOut ? "正在退出…" : "退出登录"}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        {/* Mobile offline/partial/error notice bar when needed */}
        {(!isOnline ||
          syncMeta?.status === "partial" ||
          (syncMeta?.status === "error" && !syncMeta.lastSyncedAt)) && (
          <div role="status" className="absolute inset-x-0 top-full border-b border-border bg-[var(--surface-well)] px-4 py-1.5 text-center text-[12px] text-muted-foreground sm:hidden">
            <span className="inline-flex items-center gap-1.5">
              <PixelStatusDot tone={statusTone} className="h-2 w-2" />
              <span>{statusText}</span>
              {statusDetail ? <span>· {statusDetail}</span> : null}
            </span>
          </div>
        )}

      </header>
      <ClipboardOffer key={user.id + ":" + accountEpoch} ref={clipboard} />

      <main className="flex-1 mx-auto w-full max-w-[1160px] px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>

      {/* Unsynced local data confirmation dialog on sign out */}
      <Dialog open={signOutDialogOpen} onOpenChange={setSignOutDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[var(--brand)]" />
              仍有尚未同步的本地内容
            </DialogTitle>
            <DialogDescription>
              退出登录会清除当前账号在本机 IndexedDB 中的所有缓存和未同步数据：
              <span className="mt-2 block rounded-[7px] border border-border bg-[var(--surface-tint)] px-3 py-2 font-mono text-[12px] text-foreground">
                {unsyncedCounts.pendingImports > 0 && (
                  <span className="block">
                    · 待同步网址：{unsyncedCounts.pendingImports} 条
                  </span>
                )}
                {unsyncedCounts.noteDrafts > 0 && (
                  <span className="block">
                    · 未保存笔记草稿：{unsyncedCounts.noteDrafts} 份
                  </span>
                )}
              </span>
              建议先取消退出，联网同步后再退出登录。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSignOutDialogOpen(false)}
            >
              取消退出
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmSignOut}
              disabled={signingOut}
            >
              仍要退出并清除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
