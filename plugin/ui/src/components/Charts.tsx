import { useState } from "react";
import { formatClockTime, formatDuration, formatTokens } from "../api";
import { t } from "../i18n";
import { Icon } from "../icons";
import { cn } from "../lib/utils";
import type { RecentHealthItem, TelemetryDay30 } from "../types";
import { Card, EmptyState, Pill, ScrollBox, SegmentedControl, Tip } from "./Primitives";

export const CHART_COLORS = [
  "var(--chart-0)",
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

/* ---------------- Inline KPI Sparkline ---------------- */

export function Sparkline({
  values,
  color = "var(--accent)",
}: {
  values: number[];
  color?: string;
}) {
  const pts = values.length ? values : [0, 0];
  const max = Math.max(1, ...pts);
  const w = 240;
  const h = 30;
  const pad = 3;
  const step = pts.length > 1 ? w / (pts.length - 1) : w;
  const coords = pts.map((v, i) => {
    const x = i * step;
    const y = h - pad - (Math.max(0, v) / max) * (h - pad * 2);
    return [x, y] as const;
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${w},${h} L0,${h} Z`;
  return (
    <svg className="mt-auto block h-7 w-full" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={area} fill={color} fillOpacity="0.10" />
      <path d={line} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ---------------- Activity Bar Chart (7d / 30d) ---------------- */

export type ChartMetric = "tokens" | "calls" | "duration";

export function ActivityChart({
  days,
  metric,
  onMetricChange,
}: {
  days: TelemetryDay30[];
  metric: ChartMetric;
  onMetricChange: (m: ChartMetric) => void;
}) {
  const vals = days.map((d) => (metric === "calls" ? d.calls : metric === "duration" ? d.duration_ms : d.tokens));
  const maxVal = Math.max(1, ...vals);
  const dense = days.length > 10;

  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--fg-muted)]">
            <Icon name="activity" size={13} />
          </span>
          <h2 className="text-[13.5px] font-medium text-[var(--fg)]">{t("chartTitle")}</h2>
        </div>
        <SegmentedControl
          size="sm"
          value={metric}
          onChange={onMetricChange}
          options={[
            { value: "tokens", label: t("chartTokens") },
            { value: "calls", label: t("chartCalls") },
            { value: "duration", label: t("chartLatency") },
          ]}
        />
      </div>

      {!days.length || vals.every((v) => v === 0) ? (
        <EmptyState compact>{t("chartEmpty")}</EmptyState>
      ) : (
        <div className="relative pt-2">
          <div
            className="pointer-events-none absolute inset-x-0 top-6 bottom-6 flex flex-col justify-between"
            aria-hidden="true"
          >
            <span className="border-t border-dashed border-[var(--border)]" />
            <span className="border-t border-dashed border-[var(--border)]" />
            <span className="border-t border-[var(--border)]" />
          </div>
          <div
            className="relative grid items-end gap-1.5"
            style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
          >
            {days.map((day, idx) => {
              const val = vals[idx];
              const pct = val > 0 ? Math.max(6, Math.round((val / maxVal) * 100)) : 2;
              const isToday = idx === days.length - 1;
              const showLabel = !dense || idx === 0 || idx === days.length - 1 || idx % 5 === 0;
              const fmtVal =
                metric === "calls"
                  ? String(day.calls)
                  : metric === "duration"
                    ? formatDuration(day.duration_ms)
                    : formatTokens(day.tokens);
              const tip = `${day.date}${isToday ? ` (${t("chartToday")})` : ""} · ${t("chartCalls")}: ${day.calls}${day.failed > 0 ? ` (${t("kpiFailedLabel")} ${day.failed})` : ""} · ${t("chartTokens")}: ${day.tokens.toLocaleString()}${day.duration_ms > 0 ? ` · ${formatDuration(day.duration_ms)}` : ""}`;
              return (
                <Tip key={day.date} content={tip} side="top">
                  <div className="group flex flex-col items-center gap-1.5 outline-none" tabIndex={0}>
                    {!dense && (
                      <span className="h-4 font-mono text-[10.5px] tabular-nums text-[var(--fg-subtle)] group-hover:text-[var(--fg)]">
                        {val > 0 ? fmtVal : ""}
                      </span>
                    )}
                    <div className="flex h-28 w-full items-end justify-center">
                      <div
                        className={cn(
                          "w-full max-w-[26px] rounded-t-md transition-all duration-200",
                          val <= 0
                            ? "bg-[var(--surface-3)]/50"
                            : day.failed > 0
                              ? "bg-[var(--danger)]/75 group-hover:bg-[var(--danger)]"
                              : isToday
                                ? "bg-[var(--accent)] group-hover:brightness-110"
                                : "bg-[var(--surface-active)] group-hover:bg-[var(--accent)]/85",
                        )}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                    <span className="h-4 font-mono text-[10px] text-[var(--fg-subtle)]">
                      {showLabel ? day.label || day.date.slice(5) : ""}
                    </span>
                  </div>
                </Tip>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}

/* ---------------- Recent Execution Health Rail ---------------- */

export function HealthRail({
  items,
  onInspectCall,
}: {
  items: RecentHealthItem[];
  onInspectCall?: (callId: string) => void;
}) {
  const slots = 32;
  const slice = items.slice(-slots);
  const padCount = Math.max(0, slots - slice.length);
  const okCount = slice.filter((x) => x.status === "completed").length;
  const rate = slice.length ? Math.round((100 * okCount) / slice.length) : 100;

  return (
    <Card className="flex flex-col justify-between gap-4 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--ok-soft)] text-[var(--ok)]">
            <Icon name="shieldCheck" size={13} />
          </span>
          <div>
            <h2 className="text-[13.5px] font-medium text-[var(--fg)]">{t("healthRailTitle")}</h2>
            <p className="text-[11.5px] text-[var(--fg-subtle)]">
              {slice.length ? t("healthRailSub", { n: slice.length, rate }) : t("healthRailEmpty")}
            </p>
          </div>
        </div>
        {slice.length > 0 && (
          <Pill tone={rate >= 90 ? "ok" : rate >= 70 ? "warn" : "danger"} className="font-mono tabular-nums">
            {rate}%
          </Pill>
        )}
      </div>

      <div className="grid grid-cols-32 gap-[3px]" role="list" aria-label={t("healthRailTitle")}>
        {Array.from({ length: padCount }).map((_, i) => (
          <span key={`empty-${i}`} className="h-6 rounded-[3px] bg-[var(--surface-2)]" aria-hidden="true" />
        ))}
        {slice.map((item, i) => {
          const colorCls =
            item.status === "completed"
              ? "bg-[var(--ok)]/75 hover:bg-[var(--ok)]"
              : item.status === "failed"
                ? "bg-[var(--danger)]/80 hover:bg-[var(--danger)]"
                : item.status === "cancelled"
                  ? "bg-[var(--warn)]/80 hover:bg-[var(--warn)]"
                  : "bg-[var(--accent)]/80 hover:bg-[var(--accent)]";
          const tip = `${item.model} · ${item.tool} · ${item.status} · ${formatDuration(item.duration_ms)} · ${formatTokens(item.tokens)} tok · ${formatClockTime(item.ts)}`;
          return (
            <Tip key={item.call_id || i} content={tip} side="top">
              <button
                type="button"
                aria-label={tip}
                onClick={() => {
                  if (item.call_id && onInspectCall) onInspectCall(item.call_id);
                }}
                className={cn(
                  "h-6 rounded-[3px] border-0 p-0 transition-transform duration-100 hover:scale-y-110 cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]",
                  colorCls,
                )}
              />
            </Tip>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[11.5px] text-[var(--fg-subtle)]">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)]" />
            {t("completed")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--warn)]" />
            {t("cancelled")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
            {t("failed")}
          </span>
        </div>
        <span className="font-mono tabular-nums">
          {slice.length} / {slots}
        </span>
      </div>
    </Card>
  );
}

/* ---------------- Interactive Donut Chart ---------------- */

export interface DonutSlice {
  id: string;
  label: string;
  value: number;
  subLabel?: string;
  disabled?: boolean;
}

export function DonutChart({
  slices,
  totalLabel,
  selectedId,
  onSelect,
  formatValue = formatTokens,
}: {
  slices: DonutSlice[];
  totalLabel: string;
  selectedId: string | null;
  onSelect?: (id: string) => void;
  formatValue?: (v: number) => string;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const r = 52;
  const circ = 2 * Math.PI * r;

  if (!slices.length || total <= 0) {
    return <EmptyState compact>{t("distNoData")}</EmptyState>;
  }

  let offset = 0;
  const activeKey = hovered || selectedId;

  return (
    <div className="grid grid-cols-1 items-center gap-5 sm:grid-cols-[136px_minmax(0,1fr)]">
      <div className="relative mx-auto h-[136px] w-[136px] shrink-0">
        <svg viewBox="0 0 132 132" className="h-full w-full -rotate-90">
          <circle cx="66" cy="66" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="13" />
          {slices.map((s, idx) => {
            const frac = s.value / total;
            const dash = Math.max(2, frac * circ - 1.5);
            const curOffset = offset;
            offset += frac * circ;
            const color = CHART_COLORS[idx % CHART_COLORS.length];
            const isDim = Boolean(activeKey && activeKey !== s.id);
            const isHi = activeKey === s.id;
            return (
              <circle
                key={s.id}
                cx="66"
                cy="66"
                r={r}
                fill="none"
                stroke={color}
                strokeWidth={isHi ? 15 : 12.5}
                strokeDasharray={`${dash} ${circ}`}
                strokeDashoffset={-curOffset}
                className={cn(
                  "transition-all duration-150",
                  isDim && "opacity-25",
                  s.disabled ? "cursor-default" : "cursor-pointer",
                )}
                onMouseEnter={() => setHovered(s.id)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => {
                  if (!s.disabled) onSelect?.(s.id);
                }}
              >
                <title>{`${s.label}: ${formatValue(s.value)} (${Math.round(frac * 100)}%)`}</title>
              </circle>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <strong className="max-w-[84px] truncate font-mono text-[15px] font-semibold tabular-nums text-[var(--fg)]">
            {formatValue(total)}
          </strong>
          <span className="text-[11px] text-[var(--fg-subtle)]">{totalLabel}</span>
        </div>
      </div>

      <ScrollBox className="max-h-[210px]">
        <div className="flex flex-col gap-1 pr-2">
          {slices.map((s, idx) => {
            const share = Math.round((100 * s.value) / total);
            const color = CHART_COLORS[idx % CHART_COLORS.length];
            const isSelected = selectedId === s.id;
            const isDim = Boolean(activeKey && activeKey !== s.id);
            return (
              <button
                key={s.id}
                type="button"
                disabled={s.disabled}
                aria-pressed={!s.disabled ? isSelected : undefined}
                onMouseEnter={() => setHovered(s.id)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => {
                  if (!s.disabled) onSelect?.(s.id);
                }}
                className={cn(
                  "grid grid-cols-[8px_minmax(0,1fr)_auto_36px] items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] disabled:cursor-default",
                  isSelected ? "bg-[var(--surface-3)]" : "hover:bg-[var(--surface-2)]",
                  isDim && "opacity-45",
                )}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: color }} />
                <span className="truncate font-mono text-[12px] text-[var(--fg)]" title={s.label}>
                  {s.label}
                </span>
                <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--fg)]">
                  {formatValue(s.value)}
                </span>
                <span className="text-right font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">
                  {share}%
                </span>
              </button>
            );
          })}
        </div>
      </ScrollBox>
    </div>
  );
}
