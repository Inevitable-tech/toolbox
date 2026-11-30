"use client";

import * as React from "react";
import { Activity, ArrowDown, ArrowUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  buildTrafficChartModel,
  formatDeltaPercent,
  formatVisitAxisTick,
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

function shouldShowAxisLabel(index: number, total: number, maxLabels: number): boolean {
  if (total <= maxLabels || index === 0 || index === total - 1) return true;
  const stride = Math.ceil((total - 1) / (maxLabels - 1));
  return index % stride === 0 && total - 1 - index >= stride;
}

export function ToolTrafficSection({ traffic, now }: ToolTrafficSectionProps) {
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

  const showSnapshotMonth = Boolean(
    traffic?.snapshotMonth && traffic.snapshotMonth !== activeSlot?.month
  );

  const delta = activeSlot?.deltaRatio ?? null;
  const DeltaIcon = delta !== null && delta < 0 ? ArrowDown : ArrowUp;

  return (
    <section
      aria-labelledby="section-traffic"
      className="field-plate @container rounded-[16px] p-4 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Activity aria-hidden="true" className="size-[17px] text-[var(--brand)]" />
          <h2 id="section-traffic" className="text-[14px] font-semibold text-foreground">
            网站访问量
          </h2>
          {model.isStale && <Badge variant="warning">数据滞后</Badge>}
        </div>
        {traffic && (
          <p className="break-all font-mono text-[11.5px] text-muted-foreground">
            {traffic.domain} 全站 · 月度预估
          </p>
        )}
      </div>

      {model.status === "empty" ? (
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          {traffic
            ? `尚无早于 ${model.currentUtcMonth}（UTC）的完整月份预估数据。`
            : "仅对独立主域名的官网按月采集全站访问预估；当前暂无可用月度数据。"}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="grid min-w-0 items-center gap-4 @min-[560px]:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] @min-[560px]:gap-6">
            {activeSlot && (
              <div className="min-w-0 space-y-2" aria-live="polite">
                {activeSlot.missing ? (
                  <p className="text-[24px] font-medium leading-none text-muted-foreground">
                    暂无数据
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
                    <p className="flex max-w-full flex-wrap items-baseline gap-x-1.5">
                      <span className="break-all text-[36px] font-medium leading-none tracking-[-0.045em] tabular-nums text-foreground @min-[560px]:text-[42px]">
                        {Math.round(activeSlot.value ?? 0).toLocaleString("zh-CN")}
                      </span>
                      <span className="text-[12.5px] text-muted-foreground">次访问</span>
                    </p>
                    {delta !== null && activeSlot.previousMonth && (
                      <span
                        title={`较 ${activeSlot.previousMonth}`}
                        className={cn(
                          "inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 font-mono text-[11.5px] font-medium leading-none tabular-nums",
                          delta > 0
                            ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                            : delta < 0
                              ? "bg-[var(--negative-soft)] text-[var(--negative)]"
                              : "bg-muted text-muted-foreground"
                        )}
                      >
                        <span className="sr-only">较 {activeSlot.previousMonth} </span>
                        {delta !== 0 && <DeltaIcon aria-hidden="true" className="size-3" />}
                        {formatDeltaPercent(delta)}
                      </span>
                    )}
                  </div>
                )}
                <p className="font-mono text-[11.5px] text-muted-foreground">
                  {activeSlot.month ? `${activeSlot.month} (UTC)` : "缺失月份"}
                  {activeSlot.isLatest && " · 最新完整月"}
                  {activeSlot.missing && " · 未插值"}
                </p>
              </div>
            )}

            <TrafficSeriesCanvas
              model={model}
              activeIndex={activeIndex}
              plotWidth={plotWidth}
              plotWrapRef={plotWrapRef}
              buttonRefs={buttonRefs}
              onSelect={setSelectedIndex}
              onKeyDown={handleKeyDown}
            />
          </div>

          {/* Honest contextual notes for single-point, stale, or gapped series */}
          {(model.status === "single" ||
            model.missingCount > 0 ||
            (model.isStale && model.latestSlot?.month)) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
              {model.status === "single" && <span>仅 1 个完整月份</span>}
              {model.missingCount > 0 && (
                <span>{model.missingCount} 个月缺失，未插值</span>
              )}
              {model.isStale && model.latestSlot?.month && (
                <span className="text-[var(--warning)]">
                  最新完整月份 {model.latestSlot.month}，早于上月 {model.expectedLatestMonth}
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

      {/* Simple Engagement Measures Row; show snapshot month only when it differs from selected trend month */}
      {engagementMetrics.length > 0 && traffic && (
        <div className="space-y-1.5 border-t border-border/70 pt-3">
          {showSnapshotMonth && (
            <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
              互动快照 · {traffic.snapshotMonth} (UTC)
            </div>
          )}
          <dl
            className={cn(
              "grid divide-x divide-border/70",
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
                className="min-w-0 space-y-0.5 px-3 first:pl-0 last:pr-0 sm:px-4"
              >
                <dt className="truncate text-[11.5px] text-muted-foreground">
                  <span className="sm:hidden">{metric.shortLabel}</span>
                  <span className="hidden sm:inline">{metric.label}</span>
                </dt>
                <dd className="font-mono text-[14px] sm:text-[15px] font-semibold tracking-[-0.01em] tabular-nums text-foreground">
                  {metric.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {/* Source Provenance */}
      {traffic && (
        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
          来源：Similarweb（AnyAPI / Monid）· 采集于 {traffic.sampledAt.slice(0, 10)} · 按 UTC 完整月份估算。
        </p>
      )}
    </section>
  );
}

interface TrafficSeriesCanvasProps {
  model: TrafficChartModel;
  activeIndex: number;
  plotWidth: number;
  plotWrapRef: React.RefObject<HTMLDivElement | null>;
  buttonRefs: React.MutableRefObject<Array<HTMLButtonElement | null>>;
  onSelect: (index: number) => void;
  onKeyDown: (event: React.KeyboardEvent, index: number) => void;
}

function TrafficSeriesCanvas({
  model,
  activeIndex,
  plotWidth,
  plotWrapRef,
  buttonRefs,
  onSelect,
  onKeyDown,
}: TrafficSeriesCanvasProps) {
  const height = 116;
  const padLeft = 8;
  const padRight = Math.max(
    25,
    ...model.scale.ticks.map((tick) => formatVisitAxisTick(tick).length * 10 + 7)
  );
  const padTop = 12;
  const baselineY = height - 25;
  const innerW = Math.max(1, plotWidth - padLeft - padRight);
  const innerH = baselineY - padTop;
  const slotCount = model.slots.length;
  const colWidth = innerW / slotCount;
  const maxLabels = Math.max(2, Math.min(6, Math.floor(innerW / 55)));
  const xForIndex = (idx: number) => padLeft + colWidth * (idx + 0.5);
  const yForValue = (value: number) =>
    model.scale.max > 0 ? baselineY - (value / model.scale.max) * innerH : baselineY;

  return (
    <div
      ref={plotWrapRef}
      className="relative min-w-0 w-full text-[var(--brand)]"
      data-testid="traffic-chart"
    >
      <svg
        width={plotWidth}
        height={height}
        viewBox={`0 0 ${plotWidth} ${height}`}
        aria-hidden="true"
        className="block w-full select-none"
      >
        {model.scale.ticks.map((tick) => {
          const y = yForValue(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={plotWidth - padRight}
                y1={y}
                y2={y}
                stroke={tick === 0 ? "var(--border-strong)" : "var(--border)"}
                strokeDasharray={tick === 0 ? undefined : "2 4"}
              />
              {(tick === 0 || tick === model.scale.max) && (
                <text
                  x={plotWidth - padRight + 6}
                  y={y + 3.5}
                  fill="var(--muted-foreground)"
                  fontSize={10}
                  fontFamily="var(--font-mono)"
                >
                  {formatVisitAxisTick(tick)}
                </text>
              )}
            </g>
          );
        })}

        {model.segments.map((run) => {
          const linePath = run
            .map((idx, i) => `${i === 0 ? "M" : "L"} ${xForIndex(idx)} ${yForValue(model.slots[idx].value ?? 0)}`)
            .join(" ");
          const areaPath = `${linePath} L ${xForIndex(run[run.length - 1])} ${baselineY} L ${xForIndex(run[0])} ${baselineY} Z`;

          return (
            <g key={run[0]}>
              <path d={areaPath} fill="currentColor" fillOpacity={0.1} />
              <path
                d={linePath}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {model.slots.map((slot, idx) => {
          const x = xForIndex(idx);
          const isActive = idx === activeIndex;
          if (slot.missing || slot.value === null) {
            return (
              <line key={slot.key} x1={x} x2={x} y1={padTop} y2={baselineY}
                stroke={isActive ? "currentColor" : "var(--border-strong)"} strokeDasharray="2 4" />
            );
          }
          const y = yForValue(slot.value);
          return (
            <g key={slot.key}>
              {isActive && (
                <>
                  <line x1={x} x2={x} y1={padTop} y2={baselineY}
                    stroke="currentColor" strokeOpacity={0.25} />
                  <circle cx={x} cy={y} r={8} fill="var(--brand-soft)" stroke="currentColor" strokeOpacity={0.35} />
                </>
              )}
              <circle cx={x} cy={y} r={isActive ? 4 : 2.5}
                fill={isActive ? "currentColor" : "var(--card)"} stroke="currentColor" />
            </g>
          );
        })}

        {/* UTC X-Axis Month Labels */}
        {model.slots.map((slot, idx) => {
          if (!shouldShowAxisLabel(idx, slotCount, maxLabels)) return null;
          const isActive = idx === activeIndex;
          return (
            <text
              key={slot.key}
              x={Math.max(24, Math.min(plotWidth - 24, xForIndex(idx)))}
              y={height - 7}
              textAnchor="middle"
              fill={isActive ? "var(--brand-ink)" : "var(--muted-foreground)"}
              fontSize={10}
              fontWeight={isActive ? 600 : 400}
              fontFamily="var(--font-mono)"
            >
              {slot.axisLabel}
            </text>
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
