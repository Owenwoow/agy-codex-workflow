import type { App } from "@modelcontextprotocol/ext-apps";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildThreadToSessionMap,
  callTitle,
  callTool,
  copyText,
  downloadJsonFile,
  formatClockTime,
  formatDuration,
  formatTokens,
  isLive,
  openFileInAuxPane,
  resolveLogicalSessionId,
  resolveRecordProject,
  resolveSourceKind,
} from "../api";
import { AuthAuditBadge, CallDetailsView, type DetailCacheController } from "../components/CallDetails";
import {
  Accordion,
  ActionButton,
  Button,
  Card,
  EffortBars,
  EmptyState,
  ErrorBanner,
  LiveClock,
  MarkdownView,
  Pill,
  ProviderBadge,
  SearchInput,
  SegmentedControl,
  SelectDropdown,
  StatusPill,
  pushToast,
  type ConfirmState,
} from "../components/Primitives";
import { t } from "../i18n";
import { Icon } from "../icons";
import { cn } from "../lib/utils";
import type { HandoffsPayload, TelemetryRecord, TelemetrySnapshot } from "../types";
import type { OverviewDrillParams, SourceScope } from "./OverviewTab";

export type ActivitySubTab = "history" | "handoffs";
export type TypeFilter = "all" | "task" | "ask" | "failed" | "files";
export type HistoryView = "flat" | "grouped";

interface ActivityTabProps {
  app: App;
  snapshot: TelemetrySnapshot | null;
  observedAt: number;
  handoffs: HandoffsPayload | null;
  handoffError: string;
  detailCache: DetailCacheController;
  cancellingJobs: Set<string>;
  drillRequest: OverviewDrillParams | null;
  onDrillConsumed: () => void;
  onCancelJob: (jobId: string) => Promise<void>;
  onRefreshHandoffs: () => Promise<boolean | void>;
  onClearHistory: () => Promise<void>;
  onRequestConfirm: (state: ConfirmState) => void;
}

export function ActivityTab({
  app,
  snapshot,
  observedAt,
  handoffs,
  handoffError,
  detailCache,
  cancellingJobs,
  drillRequest,
  onDrillConsumed,
  onCancelJob,
  onRefreshHandoffs,
  onClearHistory,
  onRequestConfirm,
}: ActivityTabProps) {
  const [subTab, setSubTab] = useState<ActivitySubTab>("history");
  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceScope>("all");
  const [modelFilter, setModelFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [dateFilter, setDateFilter] = useState<{ minDate: string; label: string } | null>(null);
  const [inspectedRecord, setInspectedRecord] = useState<TelemetryRecord | null>(null);
  const [viewMode, setViewMode] = useState<HistoryView>("flat");
  const [expandedCalls, setExpandedCalls] = useState<Set<string>>(() => new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const [expandedHandoffs, setExpandedHandoffs] = useState<Set<string>>(() => new Set());
  const inspectReqRef = useRef(0);

  useEffect(() => {
    if (!drillRequest) return;
    setSubTab("history");
    inspectReqRef.current += 1;
    if (drillRequest.inspectCallId) {
      const reqId = inspectReqRef.current;
      const targetId = drillRequest.inspectCallId;
      setViewMode("flat");
      setProjectFilter("");
      setModelFilter("");
      setSourceFilter("all");
      setTypeFilter("all");
      setDateFilter(null);
      setSearch("");
      setExpandedCalls((prev) => new Set(prev).add(targetId));
      const rec = [...(snapshot?.active_calls || []), ...(snapshot?.history || [])].find(
        (r) => r.call_id === targetId,
      );
      if (rec) {
        setInspectedRecord(null);
        void detailCache.load(rec);
      } else {
        void callTool<TelemetryRecord>(app, "codex_app_call_detail", { call_id: targetId })
          .then((detail) => {
            if (reqId === inspectReqRef.current && detail?.call_id) setInspectedRecord(detail);
          })
          .catch(() => {});
      }
    } else {
      setSearch("");
      setInspectedRecord(null);
      setProjectFilter(drillRequest.project ?? "");
      setModelFilter(drillRequest.model ?? "");
      setSourceFilter(drillRequest.provider ?? "all");
      setTypeFilter(drillRequest.typeFilter ?? "all");
      setDateFilter(
        drillRequest.minDate
          ? { minDate: drillRequest.minDate, label: drillRequest.rangeLabel || drillRequest.minDate }
          : null,
      );
    }
    onDrillConsumed();
  }, [drillRequest, onDrillConsumed, snapshot, detailCache, app]);

  const history = snapshot?.history || [];
  const activeCalls = snapshot?.active_calls || [];

  const { projects, hasGeneral, models } = useMemo(() => {
    const pSet = new Set<string>();
    const mSet = new Set<string>();
    let gen = false;
    for (const r of history) {
      const p = resolveRecordProject(r);
      if (p) pSet.add(p);
      else gen = true;
      if (r.model) mSet.add(r.model);
    }
    return {
      projects: [...pSet].sort(),
      hasGeneral: gen,
      models: [...mSet].sort(),
    };
  }, [history]);

  const matchesFilters = (rec: TelemetryRecord, isActive: boolean) => {
    const recDate = rec.date || (rec.timestamp || "").slice(0, 10);
    if (dateFilter && !isActive && recDate < dateFilter.minDate) return false;
    const recProj = resolveRecordProject(rec) || "__general__";
    if (projectFilter && recProj !== projectFilter) return false;
    if (sourceFilter !== "all" && resolveSourceKind(rec.provider, rec.provider_kind) !== sourceFilter) return false;
    if (modelFilter && rec.model !== modelFilter) return false;
    if (typeFilter === "task" && !rec.tool.includes("task")) return false;
    if (typeFilter === "ask" && rec.tool !== "codex_ask") return false;
    if (typeFilter === "failed" && (isActive || rec.status !== "failed")) return false;
    const filesN = Number(rec.changed_files_count ?? rec.changed_files?.length ?? 0);
    if (typeFilter === "files" && (isActive || filesN <= 0)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const hay = [
      rec.prompt_preview,
      rec.summary_preview,
      rec.model,
      rec.project || "",
      rec.session_key || "",
      rec.thread_id || "",
      rec.cwd,
      ...(Array.isArray(rec.changed_files) ? rec.changed_files.map((f) => f?.path || "") : []),
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  };

  const filteredHistory = useMemo(
    () => history.filter((r) => matchesFilters(r, false)),
    [history, dateFilter, projectFilter, sourceFilter, modelFilter, typeFilter, search],
  );

  const groupedSessions = useMemo(() => {
    if (viewMode !== "grouped") return [];
    const activeMatching = activeCalls.filter((r) => matchesFilters(r, true));
    const source = [...activeMatching, ...filteredHistory];
    const map = buildThreadToSessionMap(source);
    const groups = new Map<string, TelemetryRecord[]>();
    for (const r of source) {
      const sid = resolveLogicalSessionId(r, map);
      const list = groups.get(sid) || [];
      list.push(r);
      groups.set(sid, list);
    }
    return [...groups.entries()];
  }, [viewMode, activeCalls, filteredHistory, dateFilter, projectFilter, sourceFilter, modelFilter, typeFilter, search]);

  const toggleCall = (rec: TelemetryRecord) => {
    setExpandedCalls((prev) => {
      const next = new Set(prev);
      if (next.has(rec.call_id)) next.delete(rec.call_id);
      else {
        next.add(rec.call_id);
        void detailCache.load(rec);
      }
      return next;
    });
  };

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderCallItem = (rec: TelemetryRecord, turnNum?: number, dismissPinned?: () => void) => {
    const open = expandedCalls.has(rec.call_id);
    const view = detailCache.getMerged(rec);
    const cancelling = Boolean(rec.job_id && cancellingJobs.has(rec.job_id));
    const filesN = Number(rec.changed_files_count ?? rec.changed_files?.length ?? 0);
    const tokN = rec.token_usage?.total_tokens || 0;
    return (
      <Accordion
        key={rec.call_id}
        open={open}
        onToggle={() => toggleCall(rec)}
        header={
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <StatusPill status={cancelling ? "cancelling" : rec.status} plain />
              {turnNum !== undefined && <Pill className="font-mono">#{turnNum}</Pill>}
              <strong className="text-[12.5px] font-medium text-[var(--fg)]">
                {resolveRecordProject(rec) || t("projectGeneral")}
              </strong>
              <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--fg-muted)]">
                {callTitle(view)}
              </span>
              <AuthAuditBadge rec={view} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--fg-subtle)]">
              <ProviderBadge provider={rec.provider} providerKind={rec.provider_kind} />
              <span className="font-mono text-[var(--fg-muted)]">{rec.model}</span>
              <EffortBars effort={rec.reasoning_effort} />
              <time className="font-mono tabular-nums">{formatClockTime(rec.timestamp)}</time>
              {rec.git_branch && (
                <span className="inline-flex items-center gap-1 font-mono">
                  <Icon name="gitBranch" size={11} />
                  {rec.git_branch}
                </span>
              )}
              {tokN > 0 && <span className="font-mono tabular-nums">{formatTokens(tokN)} tok</span>}
              {filesN > 0 && <span className="font-mono tabular-nums">{filesN}F</span>}
            </div>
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
                <span>{t("cancel")}</span>
              </Button>
            )}
            {dismissPinned && (
              <Button variant="ghost" size="iconXs" aria-label={t("modalClose")} onClick={dismissPinned}>
                <Icon name="x" size={12} />
              </Button>
            )}
          </>
        }
      >
        <CallDetailsView app={app} record={rec} cache={detailCache} showCopyThread />
      </Accordion>
    );
  };

  const handleCopyJson = async () => {
    const json = JSON.stringify(filteredHistory, null, 2);
    const ok = await copyText(json);
    if (ok) pushToast(t("copiedJsonToast"), "ok");
    else pushToast(t("clipboardUnavailable", { label: "JSON", value: `${filteredHistory.length} items` }), "err");
    return ok;
  };

  const handleDownloadJson = async () => {
    const json = JSON.stringify(filteredHistory, null, 2);
    const outcome = await downloadJsonFile(app, `codex-telemetry-${new Date().toISOString().slice(0, 10)}.json`, json);
    if (outcome === "downloaded") {
      pushToast(t("exportedToast"), "ok");
      return true;
    }
    if (outcome === "copied") {
      pushToast(t("copiedJsonToast"), "info");
      return true;
    }
    if (outcome === "cancelled") {
      return false;
    }
    pushToast(t("clipboardUnavailable", { label: "JSON", value: `${filteredHistory.length} items` }), "err");
    return false;
  };

  const hasAnyTelemetry =
    (snapshot?.stats?.total_calls ?? 0) > 0 ||
    (snapshot?.stats?.details_count ?? 0) > 0 ||
    history.length > 0;

  const typeFilters: Array<[TypeFilter, string]> = [
    ["all", t("filterAll")],
    ["task", t("filterTask")],
    ["ask", t("filterAsk")],
    ["failed", t("filterFailed")],
    ["files", t("filterFiles")],
  ];

  const projectOptions = [
    { value: "", label: t("allProjects") },
    ...projects.map((p) => ({ value: p, label: p })),
    ...(hasGeneral ? [{ value: "__general__", label: t("projectGeneral") }] : []),
  ];

  const modelOptions = [
    { value: "", label: t("allModels") },
    ...models.map((m) => ({ value: m, label: m })),
  ];

  return (
    <div className="flex flex-col gap-4 animate-enter">
      {/* Sub-navigation & Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedControl<ActivitySubTab>
          value={subTab}
          onChange={(v) => {
            setSubTab(v);
            if (v === "handoffs") void onRefreshHandoffs();
          }}
          options={[
            { value: "history", label: t("subTabHistory"), badge: history.length },
            {
              value: "handoffs",
              label: t("subTabHandoffs"),
              badge: handoffs?.items?.length || undefined,
            },
          ]}
        />

        {subTab === "history" ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <SegmentedControl<HistoryView>
              size="sm"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: "flat", label: t("viewFlat") },
                { value: "grouped", label: t("viewGrouped") },
              ]}
            />
            <ActionButton
              icon="copy"
              label={t("copyJson")}
              doneLabel={t("copiedShort")}
              variant="ghost"
              size="xs"
              disabled={!filteredHistory.length}
              onClick={handleCopyJson}
            />
            <ActionButton
              icon="download"
              label={t("downloadJson")}
              variant="ghost"
              size="xs"
              disabled={!filteredHistory.length}
              onClick={handleDownloadJson}
            />
            <Button
              variant="danger"
              size="pillXs"
              disabled={!hasAnyTelemetry}
              onClick={() =>
                onRequestConfirm({
                  title: t("clearConfirmTitle"),
                  desc: t("clearConfirmDesc"),
                  confirmLabel: t("confirmDeleteAction"),
                  danger: true,
                  onConfirm: async () => {
                    inspectReqRef.current += 1;
                    await onClearHistory();
                    setExpandedCalls(new Set());
                    setExpandedGroups(new Set());
                    setInspectedRecord(null);
                  },
                })
              }
            >
              <Icon name="trash" size={12} />
              <span>{t("clearHistory")}</span>
            </Button>
          </div>
        ) : (
          <ActionButton
            icon="refresh"
            label={t("handoffsRefresh")}
            busyLabel={t("refreshing")}
            doneLabel={t("updated")}
            variant="pill"
            size="pillXs"
            onClick={onRefreshHandoffs}
          />
        )}
      </div>

      {subTab === "history" ? (
        <div className="flex flex-col gap-3.5">
          {/* Powertools-Style Pill Search + Dropdown Filter Row */}
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={t("searchPlaceholder")}
              className="min-w-[200px] flex-1"
            />
            <SelectDropdown
              value={projectFilter}
              onValueChange={setProjectFilter}
              options={projectOptions}
              ariaLabel={t("allProjects")}
              className="max-w-[165px]"
            />
            <SelectDropdown
              value={sourceFilter}
              onValueChange={(v) => setSourceFilter(v as SourceScope)}
              ariaLabel={t("filterSourceAll")}
              className="max-w-[145px]"
              options={[
                { value: "all", label: t("filterSourceAll") },
                { value: "official", label: t("filterSourceOfficial") },
                { value: "deepseek", label: t("filterSourceDeepseek") },
                { value: "relay", label: t("filterSourceRelay") },
              ]}
            />
            <SelectDropdown
              value={modelFilter}
              onValueChange={setModelFilter}
              options={modelOptions}
              ariaLabel={t("allModels")}
              className="max-w-[175px]"
            />
          </div>

          {/* Type Pill Filters + Match Count */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {typeFilters.map(([id, label]) => {
                const active = typeFilter === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTypeFilter(id)}
                    className={cn(
                      "h-6 rounded-full border px-2.5 text-[11.5px] transition-colors cursor-pointer outline-none",
                      active
                        ? "border-[var(--border-strong)] bg-[var(--surface-active)] font-medium text-[var(--fg)]"
                        : "border-[var(--border)] bg-transparent text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
              {dateFilter && (
                <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] pl-2.5 pr-1.5 text-[11.5px] text-[var(--fg)]">
                  <span>{t("dateFilterChip", { label: dateFilter.label })}</span>
                  <button
                    type="button"
                    aria-label={t("clearFilters")}
                    onClick={() => setDateFilter(null)}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--fg-muted)] hover:bg-white/10 hover:text-[var(--fg)] cursor-pointer"
                  >
                    <Icon name="x" size={11} />
                  </button>
                </span>
              )}
            </div>
            <span className="font-mono text-[11.5px] tabular-nums text-[var(--fg-subtle)]">
              {t("timelineCount", { shown: filteredHistory.length, total: history.length })}
            </span>
          </div>

          {inspectedRecord && !history.some((r) => r.call_id === inspectedRecord.call_id) && (
            <div className="flex flex-col gap-2">
              {renderCallItem(inspectedRecord, undefined, () => setInspectedRecord(null))}
            </div>
          )}

          {viewMode === "flat" ? (
            filteredHistory.length ? (
              <div className="flex flex-col gap-2">{filteredHistory.map((rec) => renderCallItem(rec))}</div>
            ) : (
              <Card>
                <EmptyState icon="history">{t("timelineEmpty")}</EmptyState>
              </Card>
            )
          ) : groupedSessions.length ? (
            <div className="flex flex-col gap-2">
              {groupedSessions.map(([sid, rows]) => {
                const latest = rows[0];
                const open = expandedGroups.has(sid);
                const totalDur = rows.reduce((s, r) => s + (r.duration_ms || 0), 0);
                return (
                  <Accordion
                    key={sid}
                    open={open}
                    onToggle={() => toggleGroup(sid)}
                    header={
                      <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <StatusPill status={latest.status} plain />
                          <strong className="text-[12.5px] font-medium text-[var(--fg)]">
                            {resolveRecordProject(latest) || t("projectGeneral")}
                          </strong>
                          <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--fg-muted)]">
                            {latest.session_key || latest.thread_id || callTitle(latest)}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Pill className="font-mono">{t("threadGroupCalls", { n: rows.length })}</Pill>
                          <span className="font-mono text-[11.5px] tabular-nums text-[var(--fg-subtle)]">
                            {formatDuration(totalDur)}
                          </span>
                        </div>
                      </div>
                    }
                  >
                    <div className="flex flex-col gap-2">
                      {rows.map((r, i) => renderCallItem(r, rows.length - i))}
                    </div>
                  </Accordion>
                );
              })}
            </div>
          ) : (
            <Card>
              <EmptyState icon="history">{t("timelineEmpty")}</EmptyState>
            </Card>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-col gap-1">
              <span className="text-[13.5px] font-medium text-[var(--fg)]">{t("subTabHandoffs")}</span>
              <span className="text-[12px] text-[var(--fg-muted)]">{t("handoffsDesc")}</span>
            </div>
            {handoffs?.handoffs_dir && (
              <Pill className="max-w-full font-mono">
                <Icon name="folderGit" size={12} />
                <span className="truncate">{handoffs.handoffs_dir}</span>
              </Pill>
            )}
          </Card>

          {handoffError && (
            <ErrorBanner>
              <Icon name="alertCircle" size={14} />
              <span>{handoffError}</span>
            </ErrorBanner>
          )}

          {!handoffs && !handoffError ? (
            <Card className="p-4">
              <span className="skel h-16" />
            </Card>
          ) : handoffs && handoffs.items.length === 0 ? (
            <Card>
              <EmptyState icon="fileText">{t("noHandoffs")}</EmptyState>
            </Card>
          ) : (
            handoffs?.items.map((item) => {
              const open = expandedHandoffs.has(item.path);
              return (
                <Card key={item.path} className="flex flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--fg-muted)]">
                        <Icon name="fileText" size={13} />
                      </span>
                      <h3 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{item.project}</h3>
                      {item.status && <Pill tone="accent">{item.status}</Pill>}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ActionButton
                        icon="arrowUpRight"
                        label={t("openInPane")}
                        doneLabel={t("openedFileView")}
                        onClick={async () => {
                          const res = await openFileInAuxPane(app, "", item.path);
                          if (res.opened) {
                            pushToast(t("openedFileView"), "ok");
                            return true;
                          }
                          if (res.copied) {
                            pushToast(t("copied", { label: t("copyPath") }), "info");
                            return true;
                          }
                          pushToast(t("clipboardUnavailable", { label: t("copyPath"), value: item.path }), "err");
                          return false;
                        }}
                      />
                      <ActionButton
                        icon="copy"
                        label={t("copyPath")}
                        doneLabel={t("copiedShort")}
                        onClick={async () => {
                          const ok = await copyText(item.path);
                          if (ok) pushToast(t("copied", { label: t("copyPath") }), "ok");
                          else pushToast(t("clipboardUnavailable", { label: t("copyPath"), value: item.path }), "err");
                          return ok;
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--fg-subtle)]">
                    <span>
                      {t("updatedAt")}: <strong className="font-medium text-[var(--fg-muted)]">{item.updated_at || item.modified_at}</strong>
                    </span>
                    <span>
                      {t("owner")}: <strong className="font-medium text-[var(--fg-muted)]">{item.owner || "—"}</strong>
                    </span>
                    {item.workspace && (
                      <span className="truncate font-mono">
                        {t("workspace")}: {item.workspace}
                      </span>
                    )}
                  </div>

                  <Accordion
                    open={open}
                    onToggle={() =>
                      setExpandedHandoffs((prev) => {
                        const next = new Set(prev);
                        if (next.has(item.path)) next.delete(item.path);
                        else next.add(item.path);
                        return next;
                      })
                    }
                    header={
                      <span className="truncate text-[12.5px] font-medium text-[var(--fg)]">
                        {item.title || "ACTIVE.md"} · <span className="font-mono font-normal text-[var(--fg-subtle)]">ACTIVE.md</span>
                      </span>
                    }
                  >
                    <MarkdownView source={item.content} cwd={item.workspace} />
                    {item.truncated && <span className="mt-2 block text-[11.5px] text-[var(--fg-subtle)]">{t("truncated")}</span>}
                  </Accordion>
                </Card>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
