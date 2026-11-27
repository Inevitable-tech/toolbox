import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Crisp ordered-dither & pixel-grid graphics for the Printed Software Field Guide
 * Light Dither identity. Strictly monochrome carbon ink + single saturated vermilion.
 */

export function PixelToolboxMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={cn("pixel-crisp", className)}
    >
      {/* Handle */}
      <rect x="5" y="2" width="6" height="2" fill="currentColor" />
      <rect x="5" y="4" width="1.5" height="1.5" fill="currentColor" />
      <rect x="9.5" y="4" width="1.5" height="1.5" fill="currentColor" />
      {/* Body */}
      <rect x="2" y="5.5" width="12" height="8.5" fill="currentColor" />
      {/* Lid seam */}
      <rect x="2" y="9" width="12" height="1" fill="#f4f1ea" />
      {/* Single saturated vermilion clasp */}
      <rect x="7" y="8" width="2" height="3" fill="#d93d11" />
    </svg>
  );
}

export function PixelStatusDot({
  tone = "online",
  className,
}: {
  tone?: "online" | "offline" | "syncing" | "warning";
  className?: string;
}) {
  const color =
    tone === "online"
      ? "#186a40"
      : tone === "syncing"
        ? "#d93d11"
        : tone === "warning"
          ? "#9a5d12"
          : "#7e7a70";

  return (
    <svg
      viewBox="0 0 8 8"
      fill="none"
      aria-hidden="true"
      className={cn("pixel-crisp shrink-0", className)}
    >
      <rect x="2" y="1" width="4" height="6" fill={color} />
      <rect x="1" y="2" width="6" height="4" fill={color} />
      {tone === "offline" && (
        <rect x="3" y="3" width="2" height="2" fill="#f4f1ea" />
      )}
    </svg>
  );
}

export function PixelEmptyShelf({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 80 48"
      fill="none"
      aria-hidden="true"
      className={cn("pixel-crisp text-foreground", className)}
    >
      {/* Ordered Bayer dither field behind index cards */}
      <rect x="6" y="6" width="2" height="2" fill="currentColor" fillOpacity="0.16" />
      <rect x="10" y="10" width="2" height="2" fill="currentColor" fillOpacity="0.12" />
      <rect x="14" y="6" width="2" height="2" fill="currentColor" fillOpacity="0.08" />
      <rect x="64" y="6" width="2" height="2" fill="currentColor" fillOpacity="0.16" />
      <rect x="68" y="10" width="2" height="2" fill="currentColor" fillOpacity="0.12" />
      <rect x="72" y="6" width="2" height="2" fill="currentColor" fillOpacity="0.08" />
      <rect x="60" y="12" width="2" height="2" fill="#d93d11" fillOpacity="0.35" />

      {/* Three archival specimen index cards standing on a printed ledger shelf */}
      <rect x="14" y="16" width="14" height="20" fill="currentColor" fillOpacity="0.07" />
      <rect x="14" y="16" width="14" height="2" fill="currentColor" fillOpacity="0.45" />
      <rect x="17" y="22" width="8" height="2" fill="currentColor" fillOpacity="0.22" />
      <rect x="17" y="26" width="5" height="2" fill="currentColor" fillOpacity="0.14" />

      <rect x="32" y="10" width="16" height="26" fill="currentColor" fillOpacity="0.11" />
      <rect x="32" y="10" width="16" height="3" fill="#d93d11" />
      <rect x="35" y="17" width="10" height="2" fill="currentColor" fillOpacity="0.58" />
      <rect x="35" y="21" width="7" height="2" fill="currentColor" fillOpacity="0.28" />
      <rect x="35" y="27" width="4" height="2" fill="#d93d11" fillOpacity="0.7" />
      <rect x="41" y="27" width="4" height="2" fill="currentColor" fillOpacity="0.18" />

      <rect x="52" y="18" width="14" height="18" fill="currentColor" fillOpacity="0.07" />
      <rect x="52" y="18" width="14" height="2" fill="currentColor" fillOpacity="0.45" />
      <rect x="55" y="24" width="8" height="2" fill="currentColor" fillOpacity="0.2" />

      {/* Crisp ink ledger baseline + dither shadow */}
      <rect x="6" y="36" width="68" height="2" fill="currentColor" fillOpacity="0.82" />
      <rect x="10" y="40" width="2" height="2" fill="currentColor" fillOpacity="0.22" />
      <rect x="18" y="40" width="2" height="2" fill="currentColor" fillOpacity="0.14" />
      <rect x="38" y="40" width="4" height="2" fill="#d93d11" fillOpacity="0.55" />
      <rect x="60" y="40" width="2" height="2" fill="currentColor" fillOpacity="0.14" />
      <rect x="68" y="40" width="2" height="2" fill="currentColor" fillOpacity="0.22" />
    </svg>
  );
}

export function PixelFeedRadar({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 80 48"
      fill="none"
      aria-hidden="true"
      className={cn("pixel-crisp text-foreground", className)}
    >
      {/* Dither backdrop */}
      <rect x="6" y="8" width="2" height="2" fill="currentColor" fillOpacity="0.12" />
      <rect x="10" y="12" width="2" height="2" fill="currentColor" fillOpacity="0.08" />
      <rect x="68" y="34" width="2" height="2" fill="currentColor" fillOpacity="0.14" />
      <rect x="72" y="30" width="2" height="2" fill="currentColor" fillOpacity="0.08" />

      {/* Ledger timeline spine */}
      <rect x="20" y="6" width="2" height="36" fill="currentColor" fillOpacity="0.28" />

      {/* Row 1: active vermilion feature release */}
      <rect x="18" y="9" width="6" height="6" fill="#d93d11" />
      <rect x="30" y="10" width="32" height="2" fill="currentColor" fillOpacity="0.72" />
      <rect x="30" y="14" width="18" height="2" fill="currentColor" fillOpacity="0.22" />

      {/* Row 2 */}
      <rect x="19" y="22" width="4" height="4" fill="currentColor" fillOpacity="0.55" />
      <rect x="30" y="22" width="26" height="2" fill="currentColor" fillOpacity="0.42" />
      <rect x="30" y="26" width="14" height="2" fill="currentColor" fillOpacity="0.16" />

      {/* Row 3 */}
      <rect x="19" y="34" width="4" height="4" fill="currentColor" fillOpacity="0.3" />
      <rect x="30" y="34" width="20" height="2" fill="currentColor" fillOpacity="0.24" />
    </svg>
  );
}

export function DitherRule({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("dither-divider", className)}
    />
  );
}
