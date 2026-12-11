import type { App } from "@modelcontextprotocol/ext-apps";
import { useMemo, useState } from "react";
import {
  buildThreadToSessionMap,
  callTitle,
  describeQuotaWindow,
  formatDuration,
  formatResetLabel,
  formatTokens,
  isLive,
  resolveRecordProject,
  resolveSourceKind,
} from "../api";
import { CallDetailsView, type DetailCacheController } from "../components/CallDetails";
import {
  ActivityChart,
  CHART_COLORS,
  DonutChart,
  HealthRail,
  Sparkline,
  type ChartMetric,
} from "../components/Charts";
import {
  Accordion,
  ActionButton,
  Button,
  Card,
  EffortBars,
  EmptyState,
  ErrorBanner,
  LiveClock,
  Pill,
  ProviderBadge,
  SegmentedControl,
  SelectDropdown,
  StatusPill,
  Switch,
  TokenVial,
} from "../components/Primitives";
import { getLang, t } from "../i18n";
import { Icon } from "../icons";
import { formatStepLabel } from "../lib/markdown";
import { cn } from "../lib/utils";
import type {
  HealthPayload,
  PolicyPayload,
  QuotaPayload,
  QuotaWindow,
  RecentHealthItem,
  SettingValue,
  TelemetryDay30,
  TelemetryModelBucket,
  TelemetryProjectBucket,
  TelemetryRecord,
  TelemetrySnapshot,
} from "../types";

export type TimeRange = "today" | "7d" | "30d" | "all";
export type SourceScope = "all" | "official" | "deepseek" | "relay";

export interface OverviewDrillParams {
  project?: string;
  model?: string;
  provider?: SourceScope;
  typeFilter?: "all" | "task" | "ask" | "failed" | "files";
  minDate?: string;
  rangeLabel?: string;
  inspectCallId?: string;
}

interface OverviewTabProps {
  app: App;
  snapshot: TelemetrySnapshot | null;
  observedAt: number;
  quota: QuotaPayload | null;
  policy: PolicyPayload | null;
  policyError: string;
  health: HealthPayload | null;
  detailCache: DetailCacheController;
  cancellingJobs: Set<string>;
  pendingKeys: Map<string, SettingValue>;
  onUpdateSetting: (key: string, value: SettingValue) => Promise<void>;
  onCancelJob: (jobId: string) => Promise<void>;
  onRefreshQuota: () => Promise<boolean | void>;
  onJumpPolicy: (category?: "model_routing" | "ui_quota") => void;
  onJumpSystem: () => void;
  onDrillDown: (params: OverviewDrillParams) => void;
}

function settingBool(policy: PolicyPayload | null, key: string, fallback = true): boolean {
  const v = policy?.values?.[key];
  return typeof v === "boolean" ? v : fallback;
}

function localDateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function cutoffDate(daysBack: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysBack);
  return localDateKey(d);
}

function buildEmptyDays(count: number): TelemetryDay30[] {
  const out: TelemetryDay30[] = [];
  const today = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const iso = localDateKey(d);
    out.push({
      date: iso,
      label: iso.slice(5),
      calls: 0,
      tokens: 0,
      input_tokens: 0,
      cached_input_tokens: 0,
      output_tokens: 0,
      failed: 0,
      duration_ms: 0,
    });
  }
  return out;
}

function aggregateFromRecords(records: TelemetryRecord[], chartDayCount: number) {
  const dayList = buildEmptyDays(chartDayCount);
  const dayMap = new Map(dayList.map((d) => [d.date, d]));
  let totalCalls = 0;
  let successCount = 0;
  let failedCount = 0;
  let totalTokens = 0;
  let inputTokens = 0;
  let cachedTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;
  let totalDurationMs = 0;
  let totalFiles = 0;
  let totalToolCalls = 0;
  const durations: number[] = [];

  const modelMap = new Map<string, TelemetryModelBucket>();
  const projectMap = new Map<string, TelemetryProjectBucket>();
  const providerMap = new Map<string, { key: string; provider: string; kind: string; calls: number; tokens: number }>();
  const toolMap = new Map<string, { tool: string; calls: number; tokens: number; files: number }>();

  for (const r of records) {
    totalCalls += 1;
    const ok = r.status === "completed";
    const isFailed = r.status === "failed";
    if (ok) successCount += 1;
    if (isFailed) failedCount += 1;
    const dur = Math.max(0, Number(r.duration_ms) || 0);
    totalDurationMs += dur;
    durations.push(dur);

    const tu = r.token_usage;
    const tok = Number(tu?.total_tokens || 0);
    const iTok = Number(tu?.input_tokens || 0);
    const cTok = Number(tu?.cached_input_tokens || 0);
    const oTok = Number(tu?.output_tokens || 0);
    const rTok = Number(tu?.reasoning_output_tokens || 0);
    const filesN = Number(r.changed_files_count ?? r.changed_files?.length ?? 0);
    const toolsN = Number(r.tool_calls_count || 0);

    totalTokens += tok;
    inputTokens += iTok;
    cachedTokens += cTok;
    outputTokens += oTok;
    reasoningTokens += rTok;
    totalFiles += filesN;
    totalToolCalls += toolsN;

    const dBucket = dayMap.get(r.date || (r.timestamp || "").slice(0, 10));
    if (dBucket) {
      dBucket.calls += 1;
      dBucket.tokens += tok;
      dBucket.input_tokens += iTok;
      dBucket.cached_input_tokens += cTok;
      dBucket.output_tokens += oTok;
      dBucket.failed += isFailed ? 1 : 0;
      dBucket.duration_ms += dur;
    }

    const mName = r.model || "unknown";
    let mb = modelMap.get(mName);
    if (!mb) {
      mb = {
        model: mName,
        provider: r.provider || "codex",
        provider_kind: r.provider_kind || "official",
        calls: 0,
        completed: 0,
        failed: 0,
        total_tokens: 0,
        input_tokens: 0,
        cached_input_tokens: 0,
        output_tokens: 0,
        reasoning_output_tokens: 0,
        cache_hit_rate: 0,
        total_duration_ms: 0,
        avg_duration_ms: 0,
        efforts: {},
      };
      modelMap.set(mName, mb);
    }
    mb.calls += 1;
    if (ok) mb.completed += 1;
    if (isFailed) mb.failed += 1;
    mb.total_tokens += tok;
    mb.input_tokens = (mb.input_tokens || 0) + iTok;
    mb.cached_input_tokens = (mb.cached_input_tokens || 0) + cTok;
    mb.output_tokens = (mb.output_tokens || 0) + oTok;
    mb.reasoning_output_tokens = (mb.reasoning_output_tokens || 0) + rTok;
    mb.total_duration_ms += dur;
    const eff = r.reasoning_effort || "default";
    mb.efforts[eff] = (mb.efforts[eff] || 0) + 1;

    const pName = resolveRecordProject(r) || "__general__";
    let pb = projectMap.get(pName);
    if (!pb) {
      pb = {
        project: pName === "__general__" ? "" : pName,
        calls: 0,
        completed: 0,
        failed: 0,
        total_tokens: 0,
        cached_input_tokens: 0,
        total_duration_ms: 0,
        files_changed_count: 0,
      };
      projectMap.set(pName, pb);
    }
    pb.calls += 1;
    if (ok) pb.completed += 1;
    if (isFailed) pb.failed += 1;
    pb.total_tokens += tok;
    pb.cached_input_tokens += cTok;
    pb.total_duration_ms += dur;
    pb.files_changed_count += filesN;

    const sk = resolveSourceKind(r.provider, r.provider_kind);
    const prKey = sk === "official" ? "official" : sk === "deepseek" ? "deepseek" : r.provider || "relay";
    const prCur = providerMap.get(prKey) || {
      key: prKey,
      provider: sk === "official" ? "codex" : r.provider || prKey,
      kind: sk,
      calls: 0,
      tokens: 0,
    };
    prCur.calls += 1;
    prCur.tokens += tok;
    providerMap.set(prKey, prCur);

    const tKey = r.tool || "codex_ask";
    const tCur = toolMap.get(tKey) || { tool: tKey, calls: 0, tokens: 0, files: 0 };
    tCur.calls += 1;
    tCur.tokens += tok;
    tCur.files += filesN;
    toolMap.set(tKey, tCur);
  }

  const byModel = [...modelMap.values()]
    .map((m) => ({
      ...m,
      avg_duration_ms: m.calls ? Math.round(m.total_duration_ms / m.calls) : 0,
      cache_hit_rate: m.input_tokens ? Math.round(((m.cached_input_tokens || 0) / m.input_tokens) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total_tokens - a.total_tokens || b.calls - a.calls);

  const byProject = [...projectMap.values()].sort((a, b) => b.total_tokens - a.total_tokens || b.calls - a.calls);
  const byProvider = [...providerMap.values()].sort((a, b) => b.tokens - a.tokens || b.calls - a.calls);
  const byTool = [...toolMap.values()].sort((a, b) => b.calls - a.calls);

  durations.sort((a, b) => a - b);
  const avgDurationMs = totalCalls ? Math.round(totalDurationMs / totalCalls) : 0;
  const p95DurationMs = durations.length ? durations[Math.min(durations.length - 1, Math.ceil(0.95 * durations.length) - 1)] : 0;
  const cacheHitRate = inputTokens > 0 ? Math.round((cachedTokens / inputTokens) * 1000) / 10 : 0;

  const recentHealth: RecentHealthItem[] = [...records]
    .slice(0, 32)
    .reverse()
    .map((r) => ({
      call_id: r.call_id,
      status: r.status,
      model: r.model,
      tool: r.tool,
      duration_ms: r.duration_ms || 0,
      tokens: r.token_usage?.total_tokens || 0,
      ts: r.timestamp,
    }));

  return {
    totalCalls,
    successCount,
    failedCount,
    totalTokens,
    inputTokens,
    cachedTokens,
    outputTokens,
    reasoningTokens,
    cacheHitRate,
    totalDurationMs,
    avgDurationMs,
    p95DurationMs,
    totalFiles,
    totalToolCalls,
    days: dayList,
    byModel,
    byProject,
    byProvider,
    byTool,
    recentHealth,
  };
}

function QuotaWindowBox({ label, win }: { label: string; win: QuotaWindow }) {
  const rem = Math.max(0, Math.min(100, win.remaining_percent));
  const used = Math.max(0, Math.min(100, win.used_percent));
  const fillCls =
    used >= 90 ? "bg-[var(--danger)]" : used >= 70 ? "bg-[var(--warn)]" : "bg-[var(--ok)]";
  const resetText = formatResetLabel(win.resets_at);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/55 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[var(--fg-muted)]">{label}</span>
        <span className="font-mono text-[15px] font-semibold tabular-nums text-[var(--fg)]">{rem}%</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
        <div className={cn("h-full rounded-full transition-all duration-300", fillCls)} style={{ width: `${rem}%` }} />
      </div>
      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">
        <span>{t("quotaUsed", { pct: used })}</span>
        <span>{resetText || "—"}</span>
      </div>
    </div>
  );
}

export function OverviewTab({
  app,
  snapshot,
  observedAt,
  quota,
  policy,
  policyError,
  health,
  detailCache,
  cancellingJobs,
  pendingKeys,
  onUpdateSetting,
  onCancelJob,
  onRefreshQuota,
  onJumpPolicy,
  onJumpSystem,
  onDrillDown,
}: OverviewTabProps) {
  const [range, setRange] = useState<TimeRange>("7d");
  const [sourceScope, setSourceScope] = useState<SourceScope>("all");
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [chartMetric, setChartMetric] = useState<ChartMetric>("tokens");
  const [breakdownTab, setBreakdownTab] = useState<"projects" | "channels">("projects");
  const [expandedLiveIds, setExpandedLiveIds] = useState<Set<string>>(() => new Set());

  const stats = snapshot?.stats;
  const activeCalls = snapshot?.active_calls || [];
  const history = snapshot?.history || [];

  const isGlobalAggregate =
    range === "all" && sourceScope === "all" && !selectedModel && selectedProject === null;
  const hasCrossFilters = Boolean(selectedModel || selectedProject !== null || sourceScope !== "all");
  const activeMinDate =
    range === "today" ? localDateKey() : range === "7d" ? cutoffDate(6) : range === "30d" ? cutoffDate(29) : "";
  const activeRangeLabel =
    range === "today" ? t("rangeToday") : range === "7d" ? t("range7d") : range === "30d" ? t("range30d") : "";

  const computed = useMemo(() => {
    if (!snapshot || !stats) return null;
    const serverDays30: TelemetryDay30[] =
      stats.daily_30d && stats.daily_30d.length
        ? stats.daily_30d
        : (stats.daily_7d || []).map((d) => ({
            ...d,
            input_tokens: 0,
            cached_input_tokens: 0,
            output_tokens: 0,
            duration_ms: 0,
          }));
    if (isGlobalAggregate) {
      return {
        totalCalls: stats.total_calls,
        successCount: stats.success_count,
        failedCount: stats.failed_count,
        totalTokens: stats.total_tokens,
        inputTokens: stats.input_tokens,
        cachedTokens: stats.cached_input_tokens,
        outputTokens: stats.output_tokens,
        reasoningTokens: stats.reasoning_output_tokens,
        cacheHitRate: stats.cache_hit_rate,
        totalDurationMs: stats.total_duration_ms ?? stats.avg_duration_ms * stats.total_calls,
        avgDurationMs: stats.avg_duration_ms,
        p95DurationMs: stats.p95_duration_ms ?? 0,
        totalFiles: stats.total_files_changed ?? 0,
        totalToolCalls: stats.total_tool_calls ?? 0,
        days: serverDays30,
        byModel: [...(stats.by_model || [])].sort((a, b) => b.total_tokens - a.total_tokens || b.calls - a.calls),
        byProject: stats.by_project || [],
        byProvider: (stats.by_provider || []).map((p) => ({
          key: `${p.provider_kind}:${p.provider}`,
          provider: p.provider,
          kind: p.provider_kind,
          calls: p.calls,
          tokens: p.total_tokens,
        })),
        byTool: (stats.by_tool || []).map((x) => ({
          tool: x.tool,
          calls: x.calls,
          tokens: x.total_tokens,
          files: x.files_changed_count,
        })),
        recentHealth: stats.recent_health || [],
        scopedRecordCount: stats.total_calls,
      };
    }

    const minDate = activeMinDate;
    const filtered = history.filter((r) => {
      const recDate = r.date || (r.timestamp || "").slice(0, 10);
      if (minDate && recDate < minDate) return false;
      if (sourceScope !== "all" && resolveSourceKind(r.provider, r.provider_kind) !== sourceScope) return false;
      if (selectedModel && r.model !== selectedModel) return false;
      if (selectedProject !== null) {
        const pKey = resolveRecordProject(r);
        if (pKey !== selectedProject) return false;
      }
      return true;
    });

    const chartDays = range === "30d" ? 30 : 7;
    const agg = aggregateFromRecords(filtered, chartDays);
    const useServerWindow =
      !hasCrossFilters && serverDays30.length > 0 && (range === "today" || range === "7d" || range === "30d");
    const serverSlice = useServerWindow
      ? serverDays30.slice(range === "today" ? -1 : range === "7d" ? -7 : -30)
      : [];
    const days =
      useServerWindow && (range === "7d" || range === "30d")
        ? serverSlice
        : useServerWindow && range === "today"
          ? serverDays30.slice(-7)
          : agg.days;

    let windowTotals: Partial<typeof agg> = {};
    if (useServerWindow) {
      const wCalls = serverSlice.reduce((s, d) => s + d.calls, 0);
      const wFailed = serverSlice.reduce((s, d) => s + d.failed, 0);
      const wCompleted = serverSlice.reduce((s, d) => s + (d.completed ?? Math.max(0, d.calls - d.failed)), 0);
      const wTokens = serverSlice.reduce((s, d) => s + d.tokens, 0);
      const wIn = serverSlice.reduce((s, d) => s + d.input_tokens, 0);
      const wCached = serverSlice.reduce((s, d) => s + d.cached_input_tokens, 0);
      const wOut = serverSlice.reduce((s, d) => s + d.output_tokens, 0);
      const wDur = serverSlice.reduce((s, d) => s + d.duration_ms, 0);
      if (wCalls > agg.totalCalls) {
        windowTotals = {
          totalCalls: wCalls,
          failedCount: wFailed,
          successCount: wCompleted,
          totalTokens: wTokens,
          inputTokens: wIn,
          cachedTokens: wCached,
          outputTokens: wOut,
          cacheHitRate: wIn > 0 ? Math.round((wCached / wIn) * 1000) / 10 : 0,
          totalDurationMs: wDur,
          avgDurationMs: wCalls > 0 ? Math.round(wDur / wCalls) : 0,
        };
      }
    }

    const projectBase =
      selectedProject !== null
        ? aggregateFromRecords(
            history.filter((r) => {
              const recDate = r.date || (r.timestamp || "").slice(0, 10);
              if (minDate && recDate < minDate) return false;
              if (sourceScope !== "all" && resolveSourceKind(r.provider, r.provider_kind) !== sourceScope) return false;
              if (selectedModel && r.model !== selectedModel) return false;
              return true;
            }),
            chartDays,
          ).byProject
        : agg.byProject;

    const modelBase =
      selectedModel !== null
        ? aggregateFromRecords(
            history.filter((r) => {
              const recDate = r.date || (r.timestamp || "").slice(0, 10);
              if (minDate && recDate < minDate) return false;
              if (sourceScope !== "all" && resolveSourceKind(r.provider, r.provider_kind) !== sourceScope) return false;
              if (selectedProject !== null && resolveRecordProject(r) !== selectedProject) return false;
              return true;
            }),
            chartDays,
          ).byModel
        : agg.byModel;

    return {
      ...agg,
      ...windowTotals,
      days,
      byModel: modelBase,
      byProject: projectBase,
      scopedRecordCount: filtered.length,
    };
  }, [snapshot, stats, history, isGlobalAggregate, hasCrossFilters, activeMinDate, range, sourceScope, selectedModel, selectedProject]);

  const showCodexQuota = settingBool(policy, "show_codex_quota", true);
  const showDsBalance = settingBool(policy, "show_deepseek_balance", true);

  const toggleLiveExpand = (rec: TelemetryRecord) => {
    setExpandedLiveIds((prev) => {
      const next = new Set(prev);
      if (next.has(rec.call_id)) next.delete(rec.call_id);
      else {
        next.add(rec.call_id);
        void detailCache.load(rec);
      }
      return next;
    });
  };

  if (!snapshot || !computed) {
    return (
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="flex flex-col gap-3 p-4">
            <span className="skel h-4 w-36" />
            <div className="grid grid-cols-2 gap-3">
              <span className="skel h-20" />
              <span className="skel h-20" />
            </div>
          </Card>
          <Card className="flex flex-col gap-3 p-4">
            <span className="skel h-4 w-36" />
            <span className="skel h-20" />
          </Card>
        </div>
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="flex flex-col gap-2.5 p-4">
              <span className="skel h-3 w-20" />
              <span className="skel h-7 w-28" />
              <span className="skel h-7 w-full" />
            </Card>
          ))}
        </div>
      </div>
    );
  }

  const successRate = computed.totalCalls ? Math.round((100 * computed.successCount) / computed.totalCalls) : 100;
  const topModel = computed.byModel[0];
  const primaryModelName = topModel?.model || snapshot.defaults.default_model || "—";
  const cacheTone = computed.cacheHitRate >= 60 ? "ok" : computed.cacheHitRate >= 25 ? "accent" : "neutral";

  const quotaWindows: Array<{ win: QuotaWindow; slot: "primary" | "secondary" }> = [];
  if (quota?.primary) quotaWindows.push({ win: quota.primary, slot: "primary" });
  if (quota?.secondary) quotaWindows.push({ win: quota.secondary, slot: "secondary" });

  const ds = quota?.deepseek_balance;
  const zone = policy?.quota_zone || "caution";
  const zoneTone = zone === "abundant" ? "ok" : zone === "exhausted" ? "danger" : "warn";
  const astraEnabled = Boolean(
    pendingKeys.get("enable_astra_model") ??
      policy?.values?.enable_astra_model ??
      policy?.enable_astra_model ??
      false,
  );
  const currentEffort = String(
    pendingKeys.get("default_reasoning_effort") ??
      policy?.values?.default_reasoning_effort ??
      policy?.default_reasoning_effort ??
      "high",
  );
  const lang = getLang();
  const policySummary = policy
    ? lang === "zh" && policy.recommended_routing_summary_zh
      ? policy.recommended_routing_summary_zh
      : policy.recommended_routing_summary
    : "";

  const donutUsesTokens = computed.byModel.some((m) => m.total_tokens > 0);
  const modelDonutSlices = computed.byModel.map((m) => ({
    id: m.model,
    label: m.model,
    value: donutUsesTokens ? m.total_tokens : m.calls,
    disabled: Boolean(m.is_other),
  }));
  const projectsUseTokens = computed.byProject.some((p) => p.total_tokens > 0);
  const maxProjectVal = Math.max(
    1,
    ...computed.byProject.map((p) => (projectsUseTokens ? p.total_tokens : p.calls)),
  );
  const providersUseTokens = computed.byProvider.some((x) => x.tokens > 0);
  const maxProviderVal = Math.max(
    1,
    ...computed.byProvider.map((x) => (providersUseTokens ? x.tokens : x.calls)),
  );

  const sessionMap = buildThreadToSessionMap(activeCalls);

  return (
    <div className="flex flex-col gap-4 animate-enter">
      {/* Scope & Linked Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<TimeRange>
            size="sm"
            value={range}
            onChange={setRange}
            ariaLabel="Time range"
            options={[
              { value: "today", label: t("rangeToday") },
              { value: "7d", label: t("range7d") },
              { value: "30d", label: t("range30d") },
              { value: "all", label: t("rangeAll") },
            ]}
          />
          <SelectDropdown
            value={sourceScope}
            onValueChange={(v) => setSourceScope(v as SourceScope)}
            ariaLabel={t("filterSourceAll")}
            size="xs"
            options={[
              { value: "all", label: t("filterSourceAll") },
              { value: "official", label: t("filterSourceOfficial") },
              { value: "deepseek", label: t("filterSourceDeepseek") },
              { value: "relay", label: t("filterSourceRelay") },
            ]}
          />
        </div>

        <span className="text-[11.5px] text-[var(--fg-subtle)]">
          {isGlobalAggregate
            ? t("scopeNoteAll")
            : t("scopeNoteHistory", {
                n: computed.scopedRecordCount,
                loaded: history.length,
                total: stats?.total_calls ?? history.length,
              })}
        </span>

        {hasCrossFilters && (
          <div className="flex basis-full flex-wrap items-center gap-1.5">
            {selectedProject !== null && (
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] pl-2.5 pr-1.5 text-[11.5px] text-[var(--fg)]">
                <span>{t("chipProject", { name: selectedProject || t("projectGeneral") })}</span>
                <button
                  type="button"
                  aria-label="Clear project"
                  onClick={() => setSelectedProject(null)}
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--fg-muted)] hover:bg-white/10 hover:text-[var(--fg)] cursor-pointer"
                >
                  <Icon name="x" size={11} />
                </button>
              </span>
            )}
            {selectedModel && (
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] pl-2.5 pr-1.5 font-mono text-[11.5px] text-[var(--fg)]">
                <span>{t("chipModel", { name: selectedModel })}</span>
                <button
                  type="button"
                  aria-label="Clear model"
                  onClick={() => setSelectedModel(null)}
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--fg-muted)] hover:bg-white/10 hover:text-[var(--fg)] cursor-pointer"
                >
                  <Icon name="x" size={11} />
                </button>
              </span>
            )}
            <Button
              variant="pill"
              size="pillXs"
              onClick={() =>
                onDrillDown({
                  project: selectedProject === null ? undefined : selectedProject || "__general__",
                  model: selectedModel || undefined,
                  provider: sourceScope,
                  minDate: activeMinDate || undefined,
                  rangeLabel: activeRangeLabel || undefined,
                })
              }
            >
              <Icon name="arrowUpRight" size={12} />
              <span>{t("drillToActivity")}</span>
            </Button>
            <Button
              variant="ghost"
              size="pillXs"
              onClick={() => {
                setSelectedModel(null);
                setSelectedProject(null);
                setSourceScope("all");
              }}
            >
              {t("clearFilters")}
            </Button>
          </div>
        )}
      </div>

      {/* Live Operations Strip */}
      {activeCalls.length > 0 && (
        <Card className="flex flex-col gap-3 border-l-2 border-l-[var(--accent)] p-4">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
              <Icon name="radio" size={13} />
            </span>
            <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("liveSectionTitle")}</h2>
            <Pill tone="accent" className="font-mono tabular-nums">{activeCalls.length}</Pill>
          </div>
          <div className="flex flex-col gap-2">
            {activeCalls.map((rec) => {
              const open = expandedLiveIds.has(rec.call_id);
              const cancelling = Boolean(rec.job_id && cancellingJobs.has(rec.job_id));
              const sid = sessionMap.get(rec.thread_id || "");
              const lastStep = rec.steps?.at(-1);
              const latestStage =
                formatStepLabel(lastStep?.label || rec.progress_note, lastStep?.kind) || t("waitingFirstStep");
              return (
                <Accordion
                  key={rec.call_id}
                  open={open}
                  onToggle={() => toggleLiveExpand(rec)}
                  header={
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      <StatusPill status={cancelling ? "cancelling" : rec.status} plain />
                      <strong className="text-[12.5px] font-medium text-[var(--fg)]">
                        {resolveRecordProject(rec) || rec.tool}
                      </strong>
                      <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--fg-muted)]">
                        {callTitle(rec)}
                      </span>
                      <ProviderBadge provider={rec.provider} providerKind={rec.provider_kind} />
                      <Pill className="font-mono">{rec.model}</Pill>
                      <EffortBars effort={rec.reasoning_effort} />
                      {sid && <span className="font-mono text-[11px] text-[var(--fg-subtle)]">#{rec.session_key}</span>}
                    </div>
                  }
                  actions={
                    <>
                      <LiveClock
                        status={rec.status}
                        elapsedMs={rec.elapsed_ms}
                        durationMs={rec.duration_ms}
                        observedAt={observedAt}
                        resetKey={rec.call_id}
                        className="text-[var(--fg-subtle)]"
                      />
                      {isLive(rec.status) && rec.job_id && (
                        <Button
                          variant="danger"
                          size="xs"
                          disabled={cancelling || rec.status === "cancelling"}
                          onClick={() => void onCancelJob(rec.job_id!)}
                        >
                          <Icon name="stop" size={10} />
                          <span>{cancelling || rec.status === "cancelling" ? t("cancelling") : t("cancel")}</span>
                        </Button>
                      )}
                    </>
                  }
                >
                  <p className="mb-2 mt-0 text-[12px] text-[var(--fg-muted)]">{latestStage}</p>
                  <CallDetailsView app={app} record={rec} cache={detailCache} showCopyThread />
                </Accordion>
              );
            })}
          </div>
        </Card>
      )}

      {/* Hero Row: Quota + Policy Snapshot */}
      <div className={cn("grid grid-cols-1 gap-4", showCodexQuota || showDsBalance ? "lg:grid-cols-2" : "")}>
        {(showCodexQuota || showDsBalance) && (
          <Card className="flex flex-col gap-3.5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--fg-muted)]">
                  <Icon name="gauge" size={13} />
                </span>
                <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("quotaTitle")}</h2>
                {showCodexQuota && quota?.available && (
                  <Pill tone="ok" className="hidden sm:inline-flex">
                    <Icon name="shieldCheck" size={11} />
                    {t("quotaSource", { plan: (quota.plan_type || "ChatGPT").toUpperCase() })}
                  </Pill>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Button variant="ghost" size="xs" onClick={() => onJumpPolicy("ui_quota")}>
                  <Icon name="sliders" size={12} />
                  <span>{t("quotaSettingsJump")}</span>
                </Button>
                <ActionButton
                  icon="refresh"
                  label={t("quotaRefresh")}
                  busyLabel={t("refreshing")}
                  doneLabel={t("updated")}
                  onClick={onRefreshQuota}
                />
              </div>
            </div>

            {showCodexQuota && (
              <>
                {!quota ? (
                  <div className="grid grid-cols-2 gap-3">
                    <span className="skel h-20" />
                    <span className="skel h-20" />
                  </div>
                ) : quota.mode === "api_key" ? (
                  <p className="m-0 text-[12.5px] text-[var(--fg-muted)]">{t("quotaApiKey")}</p>
                ) : !quota.available || !quotaWindows.length ? (
                  <p className="m-0 text-[12.5px] text-[var(--fg-muted)]">{t("quotaUnavailable")}</p>
                ) : (
                  <div className={cn("grid gap-3", quotaWindows.length === 1 ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2")}>
                    {quotaWindows.map(({ win, slot }) => {
                      const meta = describeQuotaWindow(win, slot);
                      return <QuotaWindowBox key={slot} label={meta.label} win={win} />;
                    })}
                  </div>
                )}
                {quota?.reset_credits_available != null && quota.reset_credits_available > 0 && (
                  <div className="text-[11.5px] text-[var(--fg-subtle)]">
                    {t("quotaCredits", { n: quota.reset_credits_available })}
                  </div>
                )}
              </>
            )}

            {showDsBalance && ds && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 px-3 py-2">
                <div className="flex items-center gap-2">
                  <Pill tone="accent">{t("deepseekBalanceTitle")}</Pill>
                  {ds.provider_name && <span className="text-[11.5px] text-[var(--fg-subtle)]">{ds.provider_name}</span>}
                </div>
                {!ds.configured ? (
                  <span className="text-[12px] text-[var(--fg-subtle)]">{t("deepseekBalanceNotConfigured")}</span>
                ) : !ds.available ? (
                  <span className="text-[12px] text-[var(--danger-text)]">
                    {t("deepseekBalanceUnavailable", { msg: ds.reason || "Error" })}
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    {(ds.balances || []).map((b, i) => {
                      const cur = b.currency === "CNY" ? "¥" : b.currency === "USD" ? "$" : `${b.currency} `;
                      return (
                        <div key={i} className="flex items-center gap-2">
                          <span className="font-mono text-[13.5px] font-semibold tabular-nums text-[var(--fg)]">
                            {cur}
                            {b.total_balance}
                          </span>
                          {b.topped_up_balance && (
                            <span className="font-mono text-[11px] text-[var(--fg-subtle)]">
                              {t("deepseekBalanceToppedUp", { val: `${cur}${b.topped_up_balance}` })}
                            </span>
                          )}
                          {b.granted_balance && (
                            <span className="font-mono text-[11px] text-[var(--fg-subtle)]">
                              {t("deepseekBalanceGranted", { val: `${cur}${b.granted_balance}` })}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </Card>
        )}

        {/* Active Routing Policy Snapshot */}
        <Card className="flex flex-col gap-3.5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--purple-soft)] text-[var(--purple)]">
                <Icon name="waypoints" size={13} />
              </span>
              <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("policyPreview")}</h2>
            </div>
            <div className="flex items-center gap-1.5">
              {policy && (
                <Pill tone={zoneTone}>
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  {t(zone)}
                  {policy.quota_remaining_percent != null ? ` · ${policy.quota_remaining_percent}%` : ""}
                </Pill>
              )}
              <Button variant="ghost" size="xs" onClick={() => onJumpPolicy("model_routing")}>
                <span>{t("policyAdjust")}</span>
                <Icon name="arrowRight" size={12} />
              </Button>
            </div>
          </div>

          {policyError ? (
            <ErrorBanner>
              <Icon name="alertCircle" size={14} />
              <span>{policyError}</span>
            </ErrorBanner>
          ) : !policy ? (
            <span className="skel h-20" />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/55 px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-[12px] text-[var(--fg-muted)]">{t("capacity")}</span>
                  <div className="flex items-center gap-1" aria-hidden="true">
                    {Array.from({ length: Math.max(1, policy.effective_max_codex_concurrency) }).map((_, i) => (
                      <span
                        key={i}
                        className={cn(
                          "h-2 w-2 rounded-full",
                          i < policy.active_codex_tasks ? "bg-[var(--accent)]" : "bg-[var(--surface-active)]",
                        )}
                      />
                    ))}
                  </div>
                  <strong className="font-mono text-[13px] tabular-nums text-[var(--fg)]">
                    {policy.active_codex_tasks} / {policy.effective_max_codex_concurrency}
                  </strong>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {typeof policy.require_explicit_codex_auth === "boolean" && (
                    <Pill tone={policy.require_explicit_codex_auth ? "ok" : "warn"}>
                      <Icon name={policy.require_explicit_codex_auth ? "shieldCheck" : "alertTriangle"} size={11} />
                      {t("authGateShort")} · {t(policy.require_explicit_codex_auth ? "authGateLocked" : "no")}
                    </Pill>
                  )}
                  <Pill tone={astraEnabled ? "purple" : "neutral"}>
                    {t("astraModel")} · {t(astraEnabled ? "astraEnabled" : "astraSolOnly")}
                  </Pill>
                </div>
              </div>
              {/* Quick Controls Strip: Astra toggle + Default Reasoning Effort */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-medium text-[var(--fg-muted)]">{t("astraModel")}</span>
                  <Switch
                    checked={astraEnabled}
                    disabled={pendingKeys.has("enable_astra_model")}
                    ariaLabel={t("astraModel")}
                    onChange={(next) => void onUpdateSetting("enable_astra_model", next)}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-medium text-[var(--fg-muted)]">{t("quickEffort")}</span>
                  <SegmentedControl
                    size="sm"
                    value={currentEffort}
                    disabled={pendingKeys.has("default_reasoning_effort")}
                    ariaLabel={t("quickEffort")}
                    onChange={(next) => void onUpdateSetting("default_reasoning_effort", next)}
                    options={[
                      { value: "low", label: t("effortLow") },
                      { value: "medium", label: t("effortMedium") },
                      { value: "high", label: t("effortHigh") },
                      { value: "xhigh", label: t("effortXhigh") },
                    ]}
                  />
                </div>
              </div>
              <p className="m-0 text-[12px] leading-relaxed text-[var(--fg-muted)]">
                {policySummary}
              </p>
            </>
          )}
        </Card>
      </div>

      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="flex flex-col gap-2 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--fg-muted)]">{t("kpiCalls")}</span>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
              <Icon name="zap" size={13} />
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-[24px] font-semibold leading-tight tracking-tight tabular-nums text-[var(--fg)]">
              {computed.totalCalls.toLocaleString()}
            </span>
            {isGlobalAggregate && (
              <Pill tone="accent" className="font-mono">
                {t("kpiTodayTag", { n: stats?.today_calls ?? 0 })}
              </Pill>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--fg-subtle)]">
            {computed.totalCalls > 0 ? (
              <>
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ok-text)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)]" />
                  {computed.successCount} {t("kpiSuccessLabel")} ({successRate}%)
                </span>
                {computed.failedCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onDrillDown({
                        project: selectedProject === null ? undefined : selectedProject || "__general__",
                        model: selectedModel || undefined,
                        provider: sourceScope,
                        typeFilter: "failed",
                        minDate: activeMinDate || undefined,
                        rangeLabel: activeRangeLabel || undefined,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded px-1 text-[var(--danger-text)] hover:bg-[var(--danger-soft)] hover:underline cursor-pointer"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
                    {computed.failedCount} {t("kpiFailedLabel")}
                  </button>
                )}
              </>
            ) : (
              <span>{t("kpiNoCalls")}</span>
            )}
          </div>
          <Sparkline values={computed.days.map((d) => d.calls)} color="var(--chart-0)" />
        </Card>

        <Card className="flex flex-col gap-2 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--fg-muted)]">{t("kpiTokens")}</span>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--ok-soft)] text-[var(--ok)]">
              <Icon name="cpu" size={13} />
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-[24px] font-semibold leading-tight tracking-tight tabular-nums text-[var(--fg)]">
              {formatTokens(computed.totalTokens)}
            </span>
            {computed.inputTokens > 0 && (
              <Pill tone={cacheTone} className="font-mono">
                {t("kpiCacheHit", { rate: computed.cacheHitRate.toFixed(0) })}
              </Pill>
            )}
          </div>
          <TokenVial
            usage={{
              input_tokens: computed.inputTokens,
              cached_input_tokens: computed.cachedTokens,
              output_tokens: computed.outputTokens,
            }}
          />
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[var(--fg-subtle)]">
            <span>
              {t("kpiTokenSplit", {
                inVal: formatTokens(computed.inputTokens),
                outVal: formatTokens(computed.outputTokens),
              })}
            </span>
            {computed.reasoningTokens > 0 && (
              <span>{t("kpiReasoningHint", { n: formatTokens(computed.reasoningTokens) })}</span>
            )}
          </div>
          <Sparkline values={computed.days.map((d) => d.tokens)} color="var(--chart-1)" />
        </Card>

        <Card className="flex flex-col gap-2 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--fg-muted)]">{t("kpiLatency")}</span>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--purple-soft)] text-[var(--purple)]">
              <Icon name="clock" size={13} />
            </span>
          </div>
          <div className="font-mono text-[24px] font-semibold leading-tight tracking-tight tabular-nums text-[var(--fg)]">
            {formatDuration(computed.avgDurationMs)}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[var(--fg-subtle)]">
            <span>{t("kpiP95", { p95: formatDuration(computed.p95DurationMs) })}</span>
            <span>·</span>
            <span>{t("kpiTotalCompute", { dur: formatDuration(computed.totalDurationMs) })}</span>
          </div>
          <Sparkline values={computed.days.map((d) => d.duration_ms)} color="var(--chart-2)" />
        </Card>

        <Card className="flex flex-col gap-2 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--fg-muted)]">{t("kpiOutput")}</span>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--teal-soft)] text-[var(--teal)]">
              <Icon name="fileCode" size={13} />
            </span>
          </div>
          <div
            className="truncate font-mono text-[18px] font-semibold leading-tight text-[var(--fg)]"
            title={primaryModelName}
          >
            {primaryModelName}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11.5px] text-[var(--fg-subtle)]">
            <span>{t("kpiFilesTouched", { n: computed.totalFiles })}</span>
            {computed.totalToolCalls > 0 && (
              <>
                <span>·</span>
                <span>{t("kpiToolCalls", { n: computed.totalToolCalls })}</span>
              </>
            )}
          </div>
          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
            {computed.cachedTokens > 0 && (
              <Pill tone="teal" className="font-mono">
                {t("kpiSavedTokens", { n: formatTokens(computed.cachedTokens) })}
              </Pill>
            )}
            {topModel && <Pill className="font-mono">{t("callsCountShort", { n: topModel.calls })}</Pill>}
          </div>
        </Card>
      </div>

      {/* Analytics Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <ActivityChart days={computed.days} metric={chartMetric} onMetricChange={setChartMetric} />
        <HealthRail
          items={computed.recentHealth}
          onInspectCall={(callId) => onDrillDown({ inspectCallId: callId })}
        />
      </div>

      {/* Distribution Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-4 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--fg-muted)]">
                <Icon name="layers" size={13} />
              </span>
              <div>
                <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("distModelsTitle")}</h2>
                <p className="m-0 text-[11.5px] text-[var(--fg-subtle)]">{t("distClickFilterHint")}</p>
              </div>
            </div>
            <span className="font-mono text-[11.5px] text-[var(--fg-subtle)]">{computed.byModel.length}</span>
          </div>
          <DonutChart
            slices={modelDonutSlices}
            totalLabel={donutUsesTokens ? t("chartTokens") : t("chartCalls")}
            selectedId={selectedModel}
            formatValue={donutUsesTokens ? formatTokens : (v) => String(v)}
            onSelect={(id) => setSelectedModel((prev) => (prev === id ? null : id))}
          />
        </Card>

        <Card className="flex flex-col gap-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--teal-soft)] text-[var(--teal)]">
                <Icon name="folderGit" size={13} />
              </span>
              <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("distBreakdownTitle")}</h2>
            </div>
            <SegmentedControl<"projects" | "channels">
              size="sm"
              value={breakdownTab}
              onChange={setBreakdownTab}
              options={[
                { value: "projects", label: t("distTabProjects") },
                { value: "channels", label: t("distTabChannels") },
              ]}
            />
          </div>

          {breakdownTab === "projects" ? (
            computed.byProject.length ? (
              <div className="flex flex-col gap-2">
                {computed.byProject.slice(0, 6).map((p, idx) => {
                  const val = projectsUseTokens ? p.total_tokens : p.calls;
                  const pct = Math.max(4, Math.round((100 * val) / maxProjectVal));
                  const projKey = p.project || "";
                  const isSel = selectedProject === projKey;
                  const isDim = selectedProject !== null && !isSel;
                  const color = CHART_COLORS[idx % CHART_COLORS.length];
                  return (
                    <div
                      key={projKey || "__general__"}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedProject((prev) => (prev === projKey ? null : projKey))}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedProject((prev) => (prev === projKey ? null : projKey));
                        }
                      }}
                      className={cn(
                        "flex flex-col gap-1.5 rounded-lg border px-2.5 py-2 transition-colors cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]",
                        isSel
                          ? "border-[var(--border-strong)] bg-[var(--surface-2)]"
                          : "border-transparent bg-[var(--surface-2)]/40 hover:bg-[var(--surface-2)]",
                        isDim && "opacity-45",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12.5px] font-medium text-[var(--fg)]">
                          {p.project || t("projectGeneral")}
                        </span>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--fg)]">
                            {projectsUseTokens ? formatTokens(p.total_tokens) : t("callsCountShort", { n: p.calls })}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">
                            {p.calls} {t("callsUnit")}
                            {p.files_changed_count > 0 ? ` · ${p.files_changed_count}F` : ""}
                          </span>
                          <Button
                            variant="ghost"
                            size="iconXs"
                            title={t("drillToActivity")}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDrillDown({
                                project: p.project || "__general__",
                                minDate: activeMinDate || undefined,
                                rangeLabel: activeRangeLabel || undefined,
                              });
                            }}
                          >
                            <Icon name="arrowUpRight" size={12} />
                          </Button>
                        </div>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState compact>{t("distNoData")}</EmptyState>
            )
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <span className="text-[11.5px] font-medium text-[var(--fg-subtle)]">{t("distChannelProviders")}</span>
                {computed.byProvider.length ? (
                  computed.byProvider.map((pr, i) => {
                    const metricVal = providersUseTokens ? pr.tokens : pr.calls;
                    const pct = Math.max(5, Math.round((100 * metricVal) / maxProviderVal));
                    return (
                      <div key={pr.key} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-[12px]">
                          <ProviderBadge provider={pr.provider} providerKind={pr.kind} />
                          <span className="font-mono tabular-nums text-[var(--fg)]">
                            {formatTokens(pr.tokens)} ·{" "}
                            <span className="text-[var(--fg-subtle)]">
                              {pr.calls} {t("chartCalls")}
                            </span>
                          </span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, background: CHART_COLORS[i % CHART_COLORS.length] }}
                          />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <span className="text-[12px] text-[var(--fg-subtle)]">{t("distNoData")}</span>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[11.5px] font-medium text-[var(--fg-subtle)]">{t("distChannelTools")}</span>
                {computed.byTool.length ? (
                  computed.byTool.map((tl, i) => {
                    const maxT = Math.max(1, ...computed.byTool.map((x) => x.calls));
                    const pct = Math.max(5, Math.round((100 * tl.calls) / maxT));
                    const toolLabel =
                      tl.tool === "codex_ask"
                        ? t("toolAsk")
                        : tl.tool === "codex_start_task"
                          ? t("toolAsync")
                          : t("toolCoding");
                    return (
                      <div key={tl.tool} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="font-medium text-[var(--fg)]">
                            {toolLabel} <span className="font-mono text-[11px] font-normal text-[var(--fg-subtle)]">({tl.tool})</span>
                          </span>
                          <span className="font-mono tabular-nums text-[var(--fg)]">
                            {tl.calls} {t("chartCalls")} ·{" "}
                            <span className="text-[var(--fg-subtle)]">{formatTokens(tl.tokens)}</span>
                          </span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, background: CHART_COLORS[(i + 2) % CHART_COLORS.length] }}
                          />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <span className="text-[12px] text-[var(--fg-subtle)]">{t("distNoData")}</span>
                )}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Powertools-Style Clean Model Consumption Table */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 pb-2.5 pt-3.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--fg-muted)]">
              <Icon name="cpu" size={13} />
            </span>
            <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("modelTableTitle")}</h2>
          </div>
          <span className="text-[11.5px] text-[var(--fg-subtle)]">{t("distClickFilterHint")}</span>
        </div>

        {computed.byModel.length ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12.5px] tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border)] text-[11.5px] font-normal text-[var(--fg-subtle)]">
                  <th className="px-4 py-2.5 font-normal">{t("colModel")}</th>
                  <th className="px-3 py-2.5 text-right font-normal">{t("colCalls")}</th>
                  <th className="px-3 py-2.5 text-right font-normal">{t("colTokens")}</th>
                  <th className="px-3 py-2.5 text-right font-normal">{t("colCacheHit")}</th>
                  <th className="px-3 py-2.5 text-right font-normal">{t("colAvgLatency")}</th>
                  <th className="px-4 py-2.5 text-right font-normal">{t("colAvgTokens")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {computed.byModel.map((m, idx) => {
                  const isOther = Boolean(m.is_other);
                  const isSel = !isOther && selectedModel === m.model;
                  const isDim = Boolean(selectedModel && !isSel);
                  const avgTok = m.calls ? Math.round(m.total_tokens / m.calls) : 0;
                  const hit = m.cache_hit_rate ?? 0;
                  const uncached = Math.max(0, (m.input_tokens || 0) - (m.cached_input_tokens || 0));
                  const tokTip = t("tokenTooltip", {
                    uncached: formatTokens(uncached),
                    cached: formatTokens(m.cached_input_tokens || 0),
                    output: formatTokens(m.output_tokens || 0),
                    reasoning: formatTokens(m.reasoning_output_tokens || 0),
                  });
                  return (
                    <tr
                      key={m.model}
                      tabIndex={isOther ? undefined : 0}
                      aria-selected={isOther ? undefined : isSel}
                      onClick={() => {
                        if (!isOther) setSelectedModel((prev) => (prev === m.model ? null : m.model));
                      }}
                      onKeyDown={(e) => {
                        if (isOther) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedModel((prev) => (prev === m.model ? null : m.model));
                        }
                      }}
                      className={cn(
                        "transition-colors outline-none",
                        !isOther && "cursor-pointer hover:bg-[var(--surface-2)]/65",
                        isSel && "bg-[var(--surface-2)]",
                        isDim && "opacity-45",
                      )}
                    >
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ background: CHART_COLORS[idx % CHART_COLORS.length] }}
                            />
                            <span className="font-mono font-medium text-[var(--fg)]">{m.model}</span>
                            {!isOther && <ProviderBadge provider={m.provider} providerKind={m.provider_kind} />}
                          </div>
                          <div className="flex flex-wrap items-center gap-1 pl-4">
                            {Object.entries(m.efforts || {}).map(([eff, n]) => (
                              <EffortBars key={eff} effort={eff} count={n} />
                            ))}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-[var(--fg)]">
                        <span>{m.calls}</span>
                        {m.failed > 0 && (
                          <span className="ml-1.5 text-[11px] text-[var(--danger-text)]">({m.failed}!)</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-medium text-[var(--fg)]" title={tokTip}>
                        {formatTokens(m.total_tokens)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono">
                        {m.input_tokens ? (
                          <span
                            className={cn(
                              hit >= 50
                                ? "font-medium text-[var(--ok-text)]"
                                : hit >= 20
                                  ? "text-[var(--fg)]"
                                  : "text-[var(--fg-subtle)]",
                            )}
                          >
                            {hit.toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-[var(--fg-subtle)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-[var(--fg-muted)]">
                        {formatDuration(m.avg_duration_ms)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[var(--fg-subtle)]">
                        {formatTokens(avgTok)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState compact>{t("distNoData")}</EmptyState>
        )}
      </Card>

      {/* Slim Runtime Status Footer Bar */}
      <footer className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[12px]">
        <div className="flex flex-wrap items-center gap-2.5">
          <Pill tone={!health ? "neutral" : health.ok ? "ok" : "danger"}>
            <Icon name={health?.ok ? "shieldCheck" : "alertTriangle"} size={11} />
            {!health
              ? t("protocolFooterChecking")
              : health.ok
                ? t("protocolFooterOk")
                : t("protocolFooterDegraded")}
          </Pill>
          <span className="hidden text-[var(--fg-muted)] sm:inline">
            {health?.auth_mode === "api_key" ? t("healthAuthApiKey") : t("healthAuthChatgpt")}
          </span>
          <span className="hidden text-[var(--fg-subtle)] sm:inline">·</span>
          <span className="hidden text-[var(--fg-subtle)] sm:inline">{t("healthTelemetryLocal")}</span>
        </div>
        <Button variant="ghost" size="xs" onClick={onJumpSystem}>
          <span>{t("openSystemTab")}</span>
          <Icon name="arrowRight" size={12} />
        </Button>
      </footer>
    </div>
  );
}
