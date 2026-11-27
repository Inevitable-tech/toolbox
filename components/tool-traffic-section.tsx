"use client";

import * as React from "react";
import { FieldSectionHeader } from "@/components/dither-primitives";
import { Badge } from "@/components/ui/badge";
import {
  buildTrafficChartModel,
  formatDeltaPercent,
  formatVisitAxisTick,
  formatVisitCompact,
  formatVisitExact,
  type TrafficChartModel,
  type TrafficChartSlot,
  type TrafficReport,
} from "@/lib/traffic";
import { cn } from "@/lib/utils";

interface ToolTrafficSectionProps {
  traffic?: TrafficReport | null;
  now?: Date;
}

function getSlotAriaLabel(slot: TrafficChartSlot): string {
  if (slot.missing) {
    return slot.month
      ? `${slot.month}（UTC）：该月暂无数据，未做插值`
      : "缺失月份区间：暂无数据，未做插值";
  }
  const valueText = formatVisitExact(slot.value ?? 0);
  const deltaText =
    slot.deltaRatio !== null && slot.previousMonth
      ? `，较 ${slot.previousMonth} ${formatDeltaPercent(slot.deltaRatio)}`
      : "";
  const latestTag = slot.isLatest ? "，最新完整月份" : "";
  return `${slot.month}（UTC）：预估 ${valueText}${deltaText}${latestTag}`;
}

function shouldShowAxisLabel(index: number, total: number, isNarrow: boolean): boolean {
  if (total <= (isNarrow ? 4 : 8)) return true;
  if (index === 0 || index === total - 1) return true;
  const maxLabels = isNarrow ? 3 : 6;
  const stride = Math.ceil((total - 1) / (maxLabels - 1));
  // Avoid colliding with the final label
  if (total - 1 - index < Math.ceil(stride / 2)) return false;
  return index % stride === 0;
}

export function ToolTrafficSection({ traffic, now }: ToolTrafficSectionProps) {
  const chartId = React.useId();
  const model = React.useMemo(
    () => buildTrafficChartModel(traffic, now),
    [traffic, now]
  );

  const [selectedIndex, setSelectedIndex] = React.useState<number>(model.latestIndex);
  const buttonRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const plotWrapRef = React.useRef<HTMLDivElement | null>(null);
  const [plotWidth, setPlotWidth] = React.useState<number>(560);

  // Reset active selection to the latest complete month whenever the underlying series changes
  React.useEffect(() => {
    setSelectedIndex(model.latestIndex);
  }, [model.latestIndex, traffic?.domain, traffic?.sampledAt]);

  React.useEffect(() => {
    const el = plotWrapRef.current;
    if (!el) return;

    const update = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) {
        setPlotWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
      }
    };

    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [model.status]);

  const activeIndex =
    selectedIndex >= 0 && selectedIndex < model.slots.length
      ? selectedIndex
      : model.latestIndex;
  const activeSlot = activeIndex >= 0 ? model.slots[activeIndex] : null;

  const engagementMetrics = React.useMemo(() => {
    if (!traffic) return [];
    const items: Array<{ label: string; shortLabel: string; value: string }> = [];
    if (traffic.duration != null && Number.isFinite(traffic.duration)) {
      items.push({
        label: "平均访问时长",
        shortLabel: "访问时长",
        value: `${Math.round(traffic.duration).toLocaleString("zh-CN")} 秒`,
      });
    }
    if (traffic.pages != null && Number.isFinite(traffic.pages)) {
      items.push({
        label: "每次访问页数",
        shortLabel: "访问页数",
        value: `${traffic.pages.toFixed(2)} 页`,
      });
    }
    if (traffic.bounce != null && Number.isFinite(traffic.bounce)) {
      items.push({
        label: "跳出率",
        shortLabel: "跳出率",
        value: `${(traffic.bounce * 100).toFixed(1)}%`,
      });
    }
    return items;
  }, [traffic]);

  const handleKeyDown = (event: React.KeyboardEvent, index: number) => {
    const count = model.slots.length;
    if (count <= 1) return;
    let next: number | null = null;
    if (event.key === "ArrowRight") {
      next = Math.min(count - 1, index + 1);
    } else if (event.key === "ArrowLeft") {
      next = Math.max(0, index - 1);
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = count - 1;
    }
    if (next !== null && next !== index) {
      event.preventDefault();
      setSelectedIndex(next);
      buttonRefs.current[next]?.focus();
    }
  };

  return (
    <section
      aria-labelledby="section-traffic"
      className="field-plate rounded-[11px] p-5 sm:p-6 space-y-4"
    >
      <FieldSectionHeader
        id="section-traffic"
        title="网站访问量"
        badge={
          <>
            {model.isStale && <Badge variant="warning">数据滞后</Badge>}
            {model.status === "single" && <Badge variant="outline">单月快照</Badge>}
            {model.missingCount > 0 && <Badge variant="outline">含缺失月份</Badge>}
          </>
        }
        meta={
          traffic ? (
            <>
              <span className="font-mono">{traffic.domain} 全站</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">采集于 {traffic.sampledAt.slice(0, 10)}</span>
            </>
          ) : undefined
        }
      />

      {model.status === "empty" ? (
        <div className="rounded-[9px] border border-border bg-[var(--surface-tint)] px-4 py-3.5 space-y-1.5">
          <p className="text-[13px] font-medium text-foreground">暂无完整月份访问量</p>
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {traffic
              ? `当前仅保留 ${traffic.domain} 的采集记录，尚无早于 ${model.currentUtcMonth}（UTC）的完整月份预估数据。`
              : "仅对独立主域名的官网按月采集 Similarweb 全站访问预估；当前工具暂无可用月度数据。"}
          </p>
        </div>
      ) : (
        <div className="rounded-[9px] border border-border bg-[var(--surface-tint)] p-3.5 sm:p-4 space-y-3.5">
          {/* Persistent Active-Month Readout Bar (desktop hover + mobile tap + keyboard focus) */}
          {activeSlot && (
            <div
              className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between"
              aria-live="polite"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-mono text-muted-foreground">
                  <span className="font-medium text-foreground/85 tabular-nums">
                    {activeSlot.month ? `${activeSlot.month} (UTC)` : "缺失月份"}
                  </span>
                  {activeSlot.isLatest && (
                    <Badge variant="brand" className="text-[10.5px] px-1.5 py-0">
                      最新完整月
                    </Badge>
                  )}
                  {activeSlot.missing && (
                    <Badge variant="muted" className="text-[10.5px] px-1.5 py-0">
                      缺失 · 未插值
                    </Badge>
                  )}
                  {!activeSlot.missing && activeSlot.value === 0 && (
                    <Badge variant="outline" className="text-[10.5px] px-1.5 py-0">
                      实测为 0
                    </Badge>
                  )}
                </div>

                {activeSlot.missing ? (
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="font-editorial text-[24px] sm:text-[26px] font-medium leading-none tracking-[-0.02em] text-muted-foreground">
                      暂无数据
                    </span>
                    <span className="text-[12px] text-muted-foreground">
                      该月无记录，图表留空不做插值
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="font-editorial text-[26px] sm:text-[30px] font-medium leading-none tracking-[-0.03em] tabular-nums text-foreground">
                      {Math.round(activeSlot.value ?? 0).toLocaleString("zh-CN")}
                    </span>
                    <span className="text-[12.5px] font-medium text-muted-foreground">
                      次访问
                    </span>
                    {activeSlot.deltaRatio !== null && activeSlot.previousMonth && (
                      <span
                        className={cn(
                          "font-mono text-[11.5px] font-medium tabular-nums",
                          activeSlot.deltaRatio > 0
                            ? "text-[var(--positive)]"
                            : activeSlot.deltaRatio < 0
                              ? "text-[var(--negative)]"
                              : "text-muted-foreground"
                        )}
                      >
                        较 {activeSlot.previousMonth} {formatDeltaPercent(activeSlot.deltaRatio)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono text-muted-foreground tabular-nums">
                <span>{model.completeCount} 个完整月份</span>
                {model.missingCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{model.missingCount} 个月缺失</span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Responsive Light Cyanotype SVG Time-Series Chart */}
          <TrafficSeriesCanvas
            chartId={chartId}
            model={model}
            activeIndex={activeIndex}
            plotWidth={plotWidth}
            plotWrapRef={plotWrapRef}
            buttonRefs={buttonRefs}
            onSelect={setSelectedIndex}
            onKeyDown={handleKeyDown}
          />

          {/* Honest contextual notes for single-point, stale, zero, or gapped series */}
          {(model.slots.length > 1 ||
            model.status === "single" ||
            model.missingCount > 0 ||
            (model.hasZeroMonth && !model.scale.allZero) ||
            model.isStale) && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
              {model.slots.length > 1 && <span>点选月份查看明细</span>}
              {model.status === "single" && (
                <span>仅收录 1 个完整月份，暂无多月趋势线</span>
              )}
              {model.hasZeroMonth && !model.scale.allZero && (
                <span>· 0 值月份为实测 0，与缺失留空区分</span>
              )}
              {model.missingCount > 0 && <span>· 缺失月份留空，不做插值</span>}
              {model.isStale && model.latestSlot?.month && (
                <span className="text-[var(--warning)]">
                  · 最新完整月份 {model.latestSlot.month}，早于上月 {model.expectedLatestMonth}
                </span>
              )}
            </div>
          )}

          {/* Semantic Screen-Reader Table with Exact UTC Months and Visit Values */}
          <div className="sr-only">
            <table>
              <caption>
                {traffic?.domain ?? "网站"} 月度预估访问量明细（UTC 完整月份，单位：次访问）
              </caption>
              <thead>
                <tr>
                  <th scope="col">月份 (UTC)</th>
                  <th scope="col">预估访问量（次访问）</th>
                  <th scope="col">状态</th>
                </tr>
              </thead>
              <tbody>
                {model.slots.map((slot) => (
                  <tr key={slot.key}>
                    <td>{slot.month ?? "缺失月份区间"}</td>
                    <td>{slot.missing ? "暂无数据" : formatVisitExact(slot.value ?? 0)}</td>
                    <td>
                      {slot.missing
                        ? "缺失（未插值）"
                        : slot.isLatest
                          ? model.isStale
                            ? "最新完整月份（数据滞后）"
                            : "最新完整月份"
                          : "完整月份"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Snapshot Engagement Metrics (grouped under one snapshot label instead of repeating per card) */}
      {engagementMetrics.length > 0 && traffic && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
            <span>互动快照</span>
            <span className="tabular-nums">{traffic.snapshotMonth ?? "月份未知"} (UTC)</span>
          </div>
          <div
            className={cn(
              "grid gap-2",
              engagementMetrics.length === 3
                ? "grid-cols-3"
                : engagementMetrics.length === 2
                  ? "grid-cols-2"
                  : "grid-cols-1"
            )}
          >
            {engagementMetrics.map((metric) => (
              <div
                key={metric.label}
                className="rounded-[8px] border border-border bg-[var(--surface-tint)] px-2.5 py-2 sm:px-3.5 sm:py-2.5 space-y-1 min-w-0"
              >
                <div className="truncate text-[11px] text-muted-foreground">
                  <span className="sm:hidden">{metric.shortLabel}</span>
                  <span className="hidden sm:inline">{metric.label}</span>
                </div>
                <div className="font-mono text-[13.5px] sm:text-[14.5px] font-semibold tracking-[-0.01em] tabular-nums text-foreground">
                  {metric.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Source Provenance */}
      {traffic && (
        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
          来源：Similarweb（AnyAPI / Monid）· {traffic.domain} 全站预估 · 按 UTC 完整月份统计。
        </p>
      )}
    </section>
  );
}

interface TrafficSeriesCanvasProps {
  chartId: string;
  model: TrafficChartModel;
  activeIndex: number;
  plotWidth: number;
  plotWrapRef: React.RefObject<HTMLDivElement | null>;
  buttonRefs: React.MutableRefObject<Array<HTMLButtonElement | null>>;
  onSelect: (index: number) => void;
  onKeyDown: (event: React.KeyboardEvent, index: number) => void;
}

function TrafficSeriesCanvas({
  chartId,
  model,
  activeIndex,
  plotWidth,
  plotWrapRef,
  buttonRefs,
  onSelect,
  onKeyDown,
}: TrafficSeriesCanvasProps) {
  const isNarrow = plotWidth < 420;
  const height = isNarrow ? 186 : 204;

  // Dynamic left gutter sized to longest formatted Y-axis tick (accounting for wider CJK units)
  const padLeft = React.useMemo(() => {
    const widestPx = model.scale.ticks.reduce((max, tick) => {
      const label = formatVisitAxisTick(tick);
      let px = 0;
      for (const ch of label) {
        px += ch.charCodeAt(0) > 127 ? 11.5 : 6.8;
      }
      return Math.max(max, px);
    }, 10);
    return Math.ceil(Math.max(isNarrow ? 42 : 48, widestPx + 16));
  }, [model.scale.ticks, isNarrow]);

  const padRight = isNarrow ? 20 : 28;
  const padTop = 30;
  const padBottom = 36;

  const innerW = Math.max(120, plotWidth - padLeft - padRight);
  const innerH = Math.max(80, height - padTop - padBottom);
  const baselineY = padTop + innerH;

  const slotCount = model.slots.length;

  // Center points neatly inside equal-width month columns so edge labels and touch targets never clip
  const colWidth = innerW / Math.max(slotCount, 1);
  const showAllInlineLabels =
    slotCount <= (isNarrow ? 4 : 6) && colWidth >= (isNarrow ? 50 : 56);
  const xForIndex = (idx: number) =>
    slotCount === 1 ? padLeft + innerW / 2 : padLeft + colWidth * (idx + 0.5);

  const yForValue = (value: number) => {
    if (model.scale.allZero || model.scale.max <= 0) return baselineY;
    const ratio = Math.max(0, Math.min(1, value / model.scale.max));
    return baselineY - ratio * innerH;
  };

  const gradientId = `traffic-wash-${chartId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const ditherPatternId = `traffic-dots-${chartId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <div
      ref={plotWrapRef}
      className="relative w-full overflow-hidden rounded-[8px] border border-border/85 bg-card"
      data-testid="traffic-chart"
    >
      <svg
        width={plotWidth}
        height={height}
        viewBox={`0 0 ${plotWidth} ${height}`}
        aria-hidden="true"
        className="block w-full select-none"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.015" />
          </linearGradient>
          <pattern
            id={ditherPatternId}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
          >
            <rect x="0" y="0" width="1" height="1" fill="#1d4ed8" fillOpacity="0.12" />
            <rect x="3" y="3" width="1" height="1" fill="#1d4ed8" fillOpacity="0.12" />
          </pattern>
        </defs>

        {/* Horizontal 0-based gridlines & Y-axis labels */}
        {model.scale.ticks.map((tick) => {
          const y = yForValue(tick);
          const isZero = tick === 0;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={plotWidth - padRight}
                y1={y}
                y2={y}
                stroke={isZero ? "#b8c6d8" : "#dce4ee"}
                strokeWidth={isZero ? 1.25 : 1}
                strokeDasharray={isZero ? undefined : "3 3"}
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                fill="#526075"
                fontSize={10.5}
                fontFamily="var(--font-mono)"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatVisitAxisTick(tick)}
              </text>
            </g>
          );
        })}

        {/* Calm reference guide & caption when every measured month is 0 */}
        {model.scale.allZero && (
          <g>
            <line
              x1={padLeft}
              x2={plotWidth - padRight}
              y1={padTop + innerH * 0.45}
              y2={padTop + innerH * 0.45}
              stroke="#dce4ee"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <text
              x={padLeft + innerW / 2}
              y={padTop + innerH * 0.34}
              textAnchor="middle"
              fill="#64748b"
              fontSize={isNarrow ? 10.5 : 11}
              fontFamily="var(--font-sans)"
            >
              所收录月份均为 0（实测，非缺失）
            </text>
          </g>
        )}

        {/* Active column subtle highlight & crosshair */}
        {activeIndex >= 0 && activeIndex < slotCount && (
          <g>
            <rect
              x={padLeft + activeIndex * colWidth}
              y={padTop - 8}
              width={colWidth}
              height={innerH + 8}
              fill="#1d4ed8"
              fillOpacity={0.045}
            />
            <line
              x1={xForIndex(activeIndex)}
              x2={xForIndex(activeIndex)}
              y1={padTop - 4}
              y2={baselineY}
              stroke="#1d4ed8"
              strokeOpacity={0.28}
              strokeWidth={1}
              strokeDasharray="2 3"
            />
          </g>
        )}

        {/* Missing month honest visual gap markers (no interpolated line or fill) */}
        {model.slots.map((slot, idx) => {
          if (!slot.missing) return null;
          const x = xForIndex(idx);
          const isActive = idx === activeIndex;
          const bandWidth = Math.max(10, Math.min(colWidth - 6, 44));
          return (
            <g key={`missing-${slot.key}`}>
              <rect
                x={x - bandWidth / 2}
                y={padTop}
                width={bandWidth}
                height={innerH}
                rx={3}
                fill={isActive ? "#e8f0fe" : "#f1f4f8"}
                fillOpacity={isActive ? 0.65 : 0.7}
                stroke={isActive ? "#93b4f6" : "#d4dde8"}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <line
                x1={x}
                x2={x}
                y1={padTop + 6}
                y2={baselineY - 6}
                stroke={isActive ? "#1d4ed8" : "#94a3b8"}
                strokeOpacity={isActive ? 0.45 : 0.4}
                strokeWidth={1}
                strokeDasharray="2 4"
              />
              <text
                x={x}
                y={baselineY - 10}
                textAnchor="middle"
                fill={isActive ? "#173da6" : "#64748b"}
                fontSize={10}
                fontWeight={isActive ? 600 : 400}
                fontFamily="var(--font-mono)"
              >
                {colWidth >= 46 ? "缺失" : "—"}
              </text>
            </g>
          );
        })}

        {/* Contiguous runs (>= 2 consecutive measured months): subtle cyanotype wash + crisp straight segments */}
        {model.segments.map((run, runIdx) => {
          const coords = run.map((idx) => ({
            x: xForIndex(idx),
            y: yForValue(model.slots[idx].value ?? 0),
          }));
          const linePath = coords
            .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
            .join(" ");
          const areaPath =
            `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)}` +
            ` L ${coords[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

          return (
            <g key={`seg-${runIdx}`}>
              {!model.scale.allZero && (
                <>
                  <path d={areaPath} fill={`url(#${gradientId})`} />
                  <path d={areaPath} fill={`url(#${ditherPatternId})`} />
                </>
              )}
              <path
                d={linePath}
                fill="none"
                stroke="#1d4ed8"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {/* Isolated measured point vertical reference stem (single point or point flanked by gaps) */}
        {model.slots.map((slot, idx) => {
          if (slot.missing || slot.value === null) return null;
          const inSegment = model.segments.some((run) => run.includes(idx));
          if (inSegment) return null;
          const x = xForIndex(idx);
          const y = yForValue(slot.value);
          return (
            <line
              key={`stem-${slot.key}`}
              x1={x}
              x2={x}
              y1={y}
              y2={baselineY}
              stroke="#1d4ed8"
              strokeOpacity={0.35}
              strokeWidth={1.5}
              strokeDasharray="3 3"
            />
          );
        })}

        {/* Measured points + inline compact value callouts */}
        {model.slots.map((slot, idx) => {
          if (slot.missing || slot.value === null) return null;
          const x = xForIndex(idx);
          const y = yForValue(slot.value);
          const isActive = idx === activeIndex;
          const labelY = Math.max(14, y - (isActive ? 12 : 10));

          return (
            <g key={`pt-${slot.key}`}>
              {isActive && (
                <circle
                  cx={x}
                  cy={y}
                  r={9}
                  fill="#1d4ed8"
                  fillOpacity={0.14}
                />
              )}
              <circle
                cx={x}
                cy={y}
                r={isActive ? 5 : 4}
                fill={isActive ? "#1d4ed8" : "#ffffff"}
                stroke="#1d4ed8"
                strokeWidth={2}
              />
              {(showAllInlineLabels || isActive) && (
                <text
                  x={x}
                  y={labelY}
                  textAnchor="middle"
                  fill={isActive ? "#173da6" : "#334155"}
                  fontSize={isNarrow ? 10.5 : 11}
                  fontWeight={isActive ? 600 : 500}
                  fontFamily="var(--font-mono)"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {formatVisitCompact(slot.value)}
                </text>
              )}
            </g>
          );
        })}

        {/* UTC X-Axis Month Labels */}
        {model.slots.map((slot, idx) => {
          if (!shouldShowAxisLabel(idx, slotCount, isNarrow)) return null;
          const x = xForIndex(idx);
          const isActive = idx === activeIndex;
          const pillWidth = Math.min(colWidth - 4, isNarrow ? 58 : 64);
          return (
            <g key={`xlabel-${slot.key}`}>
              {isActive && pillWidth >= 42 && (
                <rect
                  x={x - pillWidth / 2}
                  y={height - 23}
                  width={pillWidth}
                  height={18}
                  rx={4}
                  fill="#e8f0fe"
                  stroke="#b4cbf8"
                  strokeWidth={1}
                />
              )}
              <text
                x={x}
                y={height - 10.5}
                textAnchor="middle"
                fill={
                  isActive
                    ? "#173da6"
                    : slot.missing
                      ? "#7a889d"
                      : "#526075"
                }
                fontSize={isNarrow ? 10.5 : 11}
                fontWeight={isActive ? 600 : 400}
                fontFamily="var(--font-mono)"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {slot.axisLabel}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Interactive Accessible Hit Columns (Mouse Hover, Touch Tap, Keyboard Focus + Arrow Keys) */}
      <div
        role="group"
        aria-label="按月选择查看预估访问量（UTC 月份）"
        className="absolute inset-0"
      >
        {model.slots.map((slot, idx) => {
          const left = padLeft + idx * colWidth;
          const isActive = idx === activeIndex;
          return (
            <button
              key={`hit-${slot.key}`}
              ref={(el) => {
                buttonRefs.current[idx] = el;
              }}
              type="button"
              aria-pressed={isActive}
              aria-label={getSlotAriaLabel(slot)}
              onClick={() => onSelect(idx)}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") {
                  onSelect(idx);
                }
              }}
              onFocus={() => onSelect(idx)}
              onKeyDown={(e) => onKeyDown(e, idx)}
              style={{
                left: `${left}px`,
                width: `${colWidth}px`,
                top: 0,
                height: `${height}px`,
              }}
              className="absolute bg-transparent cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--brand)] focus-visible:rounded-[4px]"
            />
          );
        })}
      </div>
    </div>
  );
}
