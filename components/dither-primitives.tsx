import * as React from "react";
import { cn, hashString } from "@/lib/utils";

/**
 * Real 4x4 Bayer ordered dithering threshold matrix (values 0..15 / 16).
 * Generates crisp, deterministic, resolution-independent cyanotype halftone
 * graphics in Prussian ink (#0f1726) and Risograph Cobalt (#1d4ed8).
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
 * Fades from Prussian ink density into mineral paper with a cobalt stitch.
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
            ((direction === "ltr" && x < 7 && (x + y) % 2 === 0) ||
              (direction === "rtl" && x >= cols - 7 && (x + y) % 2 === 0) ||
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
 * Architectural cyanotype plate: cool mineral paper, Prussian ink halftone
 * topography, and a Risograph ultramarine cobalt aperture.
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

        const cx = 0.68;
        const cy = 0.42;
        const dist = Math.hypot((nx - cx) * 1.18, ny - cy);

        const inAperture = dist < 0.23;
        const inApertureHalo = dist >= 0.23 && dist < 0.36;

        if (inAperture) {
          const vDensity = 0.92 - (dist / 0.23) * 0.45;
          if (vDensity > t) {
            out.push({ x, y, fill: "#1d4ed8", opacity: 0.94 });
          }
          continue;
        }

        if (inApertureHalo) {
          const haloDensity = (1 - (dist - 0.23) / 0.13) * 0.55;
          if (haloDensity > t) {
            out.push({ x, y, fill: "#1d4ed8", opacity: 0.56 });
            continue;
          }
        }

        const ridge = 0.62 + 0.12 * Math.sin(nx * Math.PI * 2.1 - 0.6) - nx * 0.12;
        let inkDensity = 0;

        if (ny > ridge) {
          inkDensity = 0.28 + Math.min((ny - ridge) * 1.9, 0.58);
        } else {
          inkDensity = Math.max(0, (1 - nx) * 0.24 * (1 - ny * 0.7));
        }

        if (y === 45 || y === 51 || y === 57) {
          inkDensity = Math.max(inkDensity, 0.78 * (1 - nx * 0.35));
        }

        if (inkDensity > t) {
          out.push({ x, y, fill: "#0f1726", opacity: ny > ridge ? 0.84 : 0.3 });
        }
      }
    }

    return out;
  }, []);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative overflow-hidden bg-[#e7edf6] select-none",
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
      <div className="pointer-events-none absolute inset-3 border border-[#0f1726]/14" />
    </div>
  );
}

type DitherCell = { x: number; y: number; fill: string; opacity: number };

/**
 * Seeded variant of the landing plate composition: Prussian ink ridge with
 * horizontal print bands, plus one Risograph cobalt aperture and halo.
 * The landing plate is the fixed reference; every fallback cover and
 * masthead plate is a sibling of it rather than a different texture.
 */
function plateCells(cols: number, rows: number, seed: string | null): DitherCell[] {
  const hash = seed ? hashString(seed) : 0;
  const cx = seed ? 0.56 + ((hash >> 2) % 26) / 100 : 0.68;
  const cy = seed ? 0.36 + ((hash >> 7) % 14) / 100 : 0.42;
  const radius = seed ? 0.19 + ((hash >> 11) % 6) / 100 : 0.23;
  const halo = radius + 0.13;
  const phase = seed ? -0.6 + ((hash >> 14) % 7) * 0.45 : -0.6;
  const ridgeBase = seed ? 0.64 + ((hash >> 17) % 8) / 100 : 0.62;
  const bands = seed ? [0.71, 0.8, 0.89].map((v) => v + ((hash >> 20) % 3) / 100) : [45 / 63, 51 / 63, 57 / 63];
  const bandRows = new Set(bands.map((v) => Math.round(v * (rows - 1))));
  const aspect = (cols / rows) / (80 / 64);
  // Wide cover crops (15:8) keep the aperture clear of the top edge and let
  // the ink ridge sit lower so a grid of fallbacks stays light.
  const wide = seed !== null && aspect > 1.3;
  // Banner strips (mobile masthead) need a larger, centred aperture to read at 56px tall.
  const band = seed !== null && aspect > 4;

  const out: DitherCell[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const nx = x / (cols - 1);
      const ny = y / (rows - 1);
      const t = bayerThreshold(x, y);
      const dist = band
        ? Math.hypot((nx - cx) * 1.18 * aspect, ny - 0.5) * 0.42
        : Math.hypot((nx - cx) * 1.18 * aspect, ny - cy);

      if (dist < radius) {
        if (0.92 - (dist / radius) * 0.45 > t) out.push({ x, y, fill: "#1d4ed8", opacity: 0.94 });
        continue;
      }
      if (dist < halo && (1 - (dist - radius) / (halo - radius)) * 0.55 > t) {
        out.push({ x, y, fill: "#1d4ed8", opacity: 0.56 });
        continue;
      }

      const ridge = ridgeBase + (wide ? 0.1 : 0) + 0.12 * Math.sin(nx * Math.PI * 2.1 + phase) - nx * 0.12;
      let inkDensity =
        ny > ridge
          ? 0.28 + Math.min((ny - ridge) * 1.9, 0.58)
          : Math.max(0, (1 - nx) * 0.24 * (1 - ny * 0.7));
      if (bandRows.has(y) && (seed === null || ny > ridge)) inkDensity = Math.max(inkDensity, 0.78 * (1 - nx * 0.35));
      if (inkDensity > t) out.push({ x, y, fill: "#0f1726", opacity: ny > ridge ? 0.84 : 0.3 });
    }
  }
  return out;
}

/**
 * Landing-family plate artwork for any surface: fallback covers, the library
 * masthead and shared dossiers. Same palette, matrix and inset frame as the
 * sign-in plate, with the composition seeded by domain.
 */
export function DitherPlateArt({
  seed,
  cols = 80,
  rows = 64,
  framed = true,
  className,
}: {
  seed: string;
  cols?: number;
  rows?: number;
  framed?: boolean;
  className?: string;
}) {
  const paths = React.useMemo(() => {
    const groups = new Map<string, { fill: string; opacity: number; segments: string[] }>();
    for (const { x, y, fill, opacity } of plateCells(cols, rows, seed || "toolbox")) {
      const key = fill + ":" + opacity;
      if (!groups.has(key)) groups.set(key, { fill, opacity, segments: [] });
      groups.get(key)!.segments.push(`M${x} ${y}h1v1h-1z`);
    }
    return [...groups.values()];
  }, [cols, rows, seed]);
  return (
    <div aria-hidden="true" className={cn("relative overflow-hidden bg-[#e7edf6] select-none", className)}>
      <svg
        viewBox={`0 0 ${cols} ${rows}`}
        preserveAspectRatio="xMidYMid slice"
        className="pixel-crisp block h-full w-full"
      >
        {paths.map(({ fill, opacity, segments }) => (
          <path key={fill + opacity} d={segments.join("")} fill={fill} fillOpacity={opacity} />
        ))}
      </svg>
      {framed && <div className="pointer-events-none absolute inset-2.5 sm:inset-3 border border-[#0f1726]/14" />}
    </div>
  );
}

/**
 * Fallback cover for ToolBanner when no website capture is available.
 * Exact 15:8 grid matching snapshot proportions.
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
  return (
    <DitherPlateArt
      seed={seed}
      cols={size === "detail" ? 120 : 75}
      rows={size === "detail" ? 64 : 40}
      className={className}
    />
  );
}

/**
 * Printed field-guide section header with crisp ink typography,
 * optional tabular count (hidden when omitted), right-aligned metadata, and hairline rule.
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
        "flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1",
        className
      )}
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <h2
          id={id}
          className="font-editorial text-[19px] font-medium leading-tight tracking-[-0.02em] text-foreground"
        >
          {title}
        </h2>
        {typeof count === "number" && (
          <span className="font-mono text-[11.5px] font-medium text-muted-foreground tabular-nums">
            {count}
          </span>
        )}
        {badge}
      </div>
      {meta && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted-foreground">
          {meta}
        </div>
      )}
    </div>
  );
}

/**
 * Tactile segmented sentiment bar with subtle stepped print-grid sheen.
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
    <div className="relative flex h-2 w-full overflow-hidden rounded-[2px] bg-[#dfe6f0] ring-1 ring-inset ring-[#0f1726]/10">
      {posWidth > 0 && (
        <div
          style={{ width: `${posWidth}%` }}
          className="h-full bg-[#0f6e52]"
          title={`好评 ${positiveCount} 人`}
        />
      )}
      {mixedWidth > 0 && (
        <div
          style={{ width: `${mixedWidth}%` }}
          className="h-full bg-[#b06d12]"
          title={`褒贬并存 ${mixedCount} 人`}
        />
      )}
      {neutralWidth > 0 && (
        <div
          style={{ width: `${neutralWidth}%` }}
          className="h-full bg-[#64748b]"
          title={`中性使用 ${neutralCount} 人`}
        />
      )}
      {negWidth > 0 && (
        <div
          style={{ width: `${negWidth}%` }}
          className="h-full bg-[#b42334]"
          title={`负面 ${negativeCount} 人`}
        />
      )}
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
