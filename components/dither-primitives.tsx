import * as React from "react";
import { cn, hashString } from "@/lib/utils";

/**
 * Real 4x4 Bayer ordered dithering threshold matrix (values 0..15 / 16).
 * Used to generate razor-sharp, deterministic, resolution-independent
 * printed halftone graphics with zero external bitmap dependencies.
 */
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

function bayerThreshold(x: number, y: number): number {
  return (BAYER_4X4[y & 3][x & 3] + 0.5) / 16;
}

/**
 * Horizontal Bayer 4x4 ordered-dither gradient band.
 * Fades from carbon ink density on one edge into archival paper, with
 * an optional single vermilion registration stitch.
 */
export function BayerDitherStrip({
  cols = 64,
  rows = 4,
  direction = "ltr",
  accent = true,
  className,
}: {
  cols?: number;
  rows?: number;
  direction?: "ltr" | "rtl" | "center";
  accent?: boolean;
  className?: string;
}) {
  const cells = React.useMemo(() => {
    const out: Array<{ x: number; y: number; fill: string; opacity: number }> = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const nx = cols > 1 ? x / (cols - 1) : 0;
        const density =
          direction === "ltr"
            ? (1 - nx) * 0.72
            : direction === "rtl"
              ? nx * 0.72
              : (1 - Math.abs(nx - 0.5) * 2) * 0.65;

        if (density > bayerThreshold(x, y)) {
          const isAccentCell =
            accent &&
            ((direction === "ltr" && x < 6 && (x + y) % 2 === 0) ||
              (direction === "rtl" && x >= cols - 6 && (x + y) % 2 === 0) ||
              (direction === "center" &&
                Math.abs(x - Math.floor(cols / 2)) <= 2 &&
                (x + y) % 2 === 0));

          out.push({
            x,
            y,
            fill: isAccentCell ? "var(--brand)" : "var(--foreground)",
            opacity: isAccentCell ? 0.92 : 0.24,
          });
        }
      }
    }
    return out;
  }, [cols, rows, direction, accent]);

  return (
    <svg
      viewBox={`0 0 ${cols} ${rows}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className={cn("pixel-crisp block w-full", className)}
    >
      {cells.map((cell, idx) => (
        <rect
          key={idx}
          x={cell.x}
          y={cell.y}
          width="1"
          height="1"
          fill={cell.fill}
          fillOpacity={cell.opacity}
        />
      ))}
    </svg>
  );
}

/**
 * Deterministic Bayer 4x4 ordered-dither artwork for Auth screen.
 * Evokes a printed Risograph software field guide plate: crisp warm paper,
 * ordered carbon-ink halftone topography, and a single vermilion signal band.
 */
export function DitherAuthPlate({ className }: { className?: string }) {
  const cols = 80;
  const rows = 64;

  const rects = React.useMemo(() => {
    const out: Array<{ x: number; y: number; fill: string; opacity: number }> = [];

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const nx = x / (cols - 1);
        const ny = y / (rows - 1);
        const t = bayerThreshold(x, y);

        // Stepped topographic ridge + circular optical focus
        const cx = 0.68;
        const cy = 0.42;
        const dist = Math.hypot((nx - cx) * 1.18, ny - cy);

        // Vermilion focal aperture ring + rising diagonal registration band
        const inAperture = dist < 0.23;
        const inApertureHalo = dist >= 0.23 && dist < 0.36;

        if (inAperture) {
          const vDensity = 0.92 - (dist / 0.23) * 0.45;
          if (vDensity > t) {
            out.push({ x, y, fill: "#d93d11", opacity: 0.94 });
          }
          continue;
        }

        if (inApertureHalo) {
          const haloDensity = (1 - (dist - 0.23) / 0.13) * 0.55;
          if (haloDensity > t) {
            out.push({ x, y, fill: "#d93d11", opacity: 0.58 });
            continue;
          }
        }

        // Architectural horizon field & diagonal paper grain gradient
        const ridge = 0.62 + 0.12 * Math.sin(nx * Math.PI * 2.1 - 0.6) - nx * 0.12;
        let inkDensity = 0;

        if (ny > ridge) {
          inkDensity = 0.28 + Math.min((ny - ridge) * 1.9, 0.58);
        } else {
          // Subtle upper atmospheric halftone falloff toward top-left
          inkDensity = Math.max(0, (1 - nx) * 0.24 * (1 - ny * 0.7));
        }

        // Crisp geometric index lines carved through lower half
        if (y === 45 || y === 51 || y === 57) {
          inkDensity = Math.max(inkDensity, 0.78 * (1 - nx * 0.35));
        }

        if (inkDensity > t) {
          out.push({ x, y, fill: "#131210", opacity: ny > ridge ? 0.86 : 0.32 });
        }
      }
    }

    return out;
  }, []);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative overflow-hidden bg-[#efeae0] select-none",
        className
      )}
    >
      <svg
        viewBox={`0 0 ${cols} ${rows}`}
        preserveAspectRatio="xMidYMid slice"
        className="pixel-crisp block h-full w-full"
      >
        {rects.map((r, i) => (
          <rect
            key={i}
            x={r.x}
            y={r.y}
            width="1"
            height="1"
            fill={r.fill}
            fillOpacity={r.opacity}
          />
        ))}
      </svg>
      {/* Crisp hairline framing inset */}
      <div className="pointer-events-none absolute inset-3 border border-[#131210]/15" />
    </div>
  );
}

/**
 * Deterministic Bayer 4x4 ordered-dither fallback specimen banner for ToolBanner.
 * Uses strictly the printed field guide palette (archival paper, carbon ink,
 * single saturated vermilion) with deterministic geometric composition per domain.
 */
export function DitherSpecimenCanvas({
  seed,
  size = "card",
  className,
}: {
  seed: string;
  size?: "card" | "detail";
  className?: string;
}) {
  const cols = size === "detail" ? 112 : 76;
  const rows = size === "detail" ? 52 : 42;

  const rects = React.useMemo(() => {
    const hash = hashString(seed || "toolbox");
    const variant = hash % 4;
    const focusX = 0.58 + ((hash >> 3) % 26) / 100; // 0.58..0.83
    const focusY = 0.24 + ((hash >> 8) % 28) / 100; // 0.24..0.51

    const out: Array<{ x: number; y: number; fill: string; opacity: number }> = [];

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const nx = x / (cols - 1);
        const ny = y / (rows - 1);
        const t = bayerThreshold(x, y);

        let inkDensity = 0;
        let accentDensity = 0;

        if (variant === 0) {
          // Concentric halftone lens in upper-right + horizontal index fade
          const d = Math.hypot((nx - focusX) * 1.65, ny - focusY);
          accentDensity = d < 0.28 ? (1 - d / 0.28) * 0.72 : 0;
          inkDensity = Math.max(0, (nx * 0.42 + (1 - ny) * 0.14) - 0.1);
        } else if (variant === 1) {
          // Diagonal Risograph sweep + vermilion registration bar
          const diag = nx * 0.78 + (1 - ny) * 0.45;
          inkDensity = Math.max(0, (diag - 0.35) * 0.68);
          if (Math.abs(nx - focusX) < 0.11 && ny < 0.65) {
            accentDensity = (1 - ny / 0.65) * 0.78;
          }
        } else if (variant === 2) {
          // Stepped archival waveform terraces
          const wave = 0.42 + 0.18 * Math.sin(nx * Math.PI * 2.4 + (hash % 5));
          inkDensity = ny < wave ? (wave - ny) * 0.85 : (ny - wave) * 0.22;
          const d = Math.hypot((nx - focusX) * 1.7, ny - 0.34);
          if (d < 0.22) accentDensity = (1 - d / 0.22) * 0.82;
        } else {
          // Precision corner prism & ruled halftone grid
          const corner = Math.max(0, nx - 0.28) * Math.max(0, 1 - ny * 0.85);
          inkDensity = corner * 0.74;
          if (nx > focusX - 0.08 && nx < focusX + 0.12 && ny > 0.12 && ny < 0.56) {
            accentDensity = 0.66 * (1 - Math.abs(ny - 0.34) / 0.26);
          }
        }

        if (accentDensity > t) {
          out.push({ x, y, fill: "#d93d11", opacity: 0.82 });
        } else if (inkDensity > t) {
          out.push({ x, y, fill: "#131210", opacity: 0.26 });
        }
      }
    }

    return out;
  }, [seed, cols, rows]);

  return (
    <svg
      viewBox={`0 0 ${cols} ${rows}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className={cn("pixel-crisp block h-full w-full", className)}
    >
      {rects.map((r, idx) => (
        <rect
          key={idx}
          x={r.x}
          y={r.y}
          width="1"
          height="1"
          fill={r.fill}
          fillOpacity={r.opacity}
        />
      ))}
    </svg>
  );
}

/**
 * Printed field-guide section header with confident ink typography,
 * optional tabular count, right-aligned metadata slot, and crisp rule.
 */
export function FieldSectionHeader({
  id,
  title,
  count,
  badge,
  meta,
  className,
}: {
  id?: string;
  title: string;
  count?: number;
  badge?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5 border-b border-border pb-3",
        className
      )}
    >
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h2
          id={id}
          className="text-[16px] font-semibold tracking-[-0.02em] text-foreground"
        >
          {title}
        </h2>
        {typeof count === "number" && (
          <span className="font-mono text-[12px] font-medium text-muted-foreground tabular-nums">
            {count}
          </span>
        )}
        {badge}
      </div>
      {meta && (
        <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
          {meta}
        </div>
      )}
    </div>
  );
}

/**
 * Tactile segmented sentiment bar with subtle Bayer-dithered texture overlay
 * so community breakdowns feel printed rather than generic flat bars.
 */
export function DitherSentimentBar({
  positiveCount,
  mixedCount,
  neutralCount,
  negativeCount,
  sampleCount,
}: {
  positiveCount: number;
  mixedCount: number;
  neutralCount: number;
  negativeCount: number;
  sampleCount: number;
}) {
  const total = Math.max(sampleCount, 1);
  const posWidth = (positiveCount / total) * 100;
  const mixedWidth = (mixedCount / total) * 100;
  const neutralWidth = (neutralCount / total) * 100;
  const negWidth = (negativeCount / total) * 100;

  return (
    <div className="relative flex h-2.5 w-full overflow-hidden rounded-[3px] border border-[#131210]/15 bg-[#e6e1d6]">
      {posWidth > 0 && (
        <div
          style={{ width: `${posWidth}%` }}
          className="h-full bg-[#186a40]"
          title={`好评 ${positiveCount} 人`}
        />
      )}
      {mixedWidth > 0 && (
        <div
          style={{ width: `${mixedWidth}%` }}
          className="h-full bg-[#b97718]"
          title={`褒贬并存 ${mixedCount} 人`}
        />
      )}
      {neutralWidth > 0 && (
        <div
          style={{ width: `${neutralWidth}%` }}
          className="h-full bg-[#a8a296]"
          title={`中性 ${neutralCount} 人`}
        />
      )}
      {negWidth > 0 && (
        <div
          style={{ width: `${negWidth}%` }}
          className="h-full bg-[#c43729]"
          title={`负面 ${negativeCount} 人`}
        />
      )}
      {/* Subtle 2px stepped print-grid sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "repeating-linear-gradient(90deg, transparent 0, transparent 5px, rgba(255,255,255,0.65) 5px, rgba(255,255,255,0.65) 6px)",
        }}
      />
    </div>
  );
}
