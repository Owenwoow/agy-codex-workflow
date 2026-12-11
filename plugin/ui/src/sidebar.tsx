import { App } from "@modelcontextprotocol/ext-apps";
import * as Popover from "@radix-ui/react-popover";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  applyThemeFromContext,
  buildThreadToSessionMap,
  callTitle,
  callTool,
  copyText,
  extractStructuredPayload,
  formatClockTime,
  formatDuration,
  initFallbackTheme,
  isLive,
  resolveLogicalSessionId,
  resolveRecordProject,
  registerUiApp,
} from "./api";
import { OverviewCallCard, useCallDetailCache } from "./components/CallDetails";
import {
  ActionButton,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  ScrollBox,
  SelectDropdown,
  StatusPill,
  Tip,
  ToastHost,
  TooltipProvider,
  initDocumentLang,
  pushToast,
} from "./components/Primitives";
import { t, useLang } from "./i18n";
import { Icon } from "./icons";
import { cn } from "./lib/utils";
import type { TelemetryRecord, TelemetrySnapshot } from "./types";

const app = new App({ name: "Codex Live", version: "5.0.0" }, {});
registerUiApp(app);
initFallbackTheme();
initDocumentLang();

const GENERAL_PROJECT = "__general__";

function projectOf(r: TelemetryRecord): string {
  return resolveRecordProject(r) || GENERAL_PROJECT;
}

function hasValidFocus(hint?: TelemetrySnapshot["focus"] | null): boolean {
  return Boolean(hint && (hint.thread_id || hint.session_key || hint.project));
}

function statusDotColor(status?: string): string {
  switch (status) {
    case "completed":
      return "bg-[var(--ok)]";
    case "failed":
      return "bg-[var(--danger)]";
    case "running":
    case "cancelling":
      return "bg-[var(--accent)] animate-pulse-ring";
    case "queued":
    case "interrupted":
      return "bg-[var(--warn)]";
    default:
      return "bg-[var(--fg-subtle)]";
  }
}

function TurnStepper({
  turns,
  activeIdx,
  activeId,
  onSelect,
}: {
  turns: TelemetryRecord[];
  activeIdx: number;
  activeId?: string;
  onSelect: (rec: TelemetryRecord) => void;
}) {
  const [open, setOpen] = useState(false);
  if (turns.length <= 1 || activeIdx < 0) return null;

  const canPrev = activeIdx > 0;
  const canNext = activeIdx < turns.length - 1;
  const ordered = turns.map((r, i) => ({ rec: r, num: i + 1 })).reverse();

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div className="inline-flex h-6 shrink-0 items-center rounded-full border border-[var(--border)] bg-[var(--surface-2)]/80 p-[2px]">
        <Tip content={t("turnPrev")}>
          <button
            type="button"
            aria-label={t("turnPrev")}
            disabled={!canPrev}
            onClick={() => {
              if (canPrev) onSelect(turns[activeIdx - 1]);
            }}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--fg)] disabled:pointer-events-none disabled:opacity-30 cursor-pointer outline-none"
          >
            <Icon name="chevronLeft" size={12} />
          </button>
        </Tip>

        <Popover.Trigger asChild>
          <button
            type="button"
            title={t("turnListTip")}
            aria-label={t("turnOf", { cur: activeIdx + 1, total: turns.length })}
            className="inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 font-mono text-[11px] tabular-nums text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--fg)] data-[state=open]:bg-[var(--surface-active)] data-[state=open]:text-[var(--fg)] cursor-pointer outline-none"
          >
            <span className="font-medium text-[var(--fg)]">{activeIdx + 1}</span>
            <span className="text-[var(--fg-subtle)]">/</span>
            <span>{turns.length}</span>
          </button>
        </Popover.Trigger>

        <Tip content={t("turnNext")}>
          <button
            type="button"
            aria-label={t("turnNext")}
            disabled={!canNext}
            onClick={() => {
              if (canNext) onSelect(turns[activeIdx + 1]);
            }}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--fg)] disabled:pointer-events-none disabled:opacity-30 cursor-pointer outline-none"
          >
            <Icon name="chevronRight" size={12} />
          </button>
        </Tip>
      </div>

      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          className="radix-pop z-[9400] w-[310px] max-w-[calc(100vw-24px)] overflow-hidden rounded-xl p-1.5 text-[var(--fg)] outline-none"
        >
          <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
            <span className="text-[11.5px] font-medium text-[var(--fg-muted)]">{t("turnListTitle")}</span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">{turns.length}</span>
          </div>
          <ScrollBox className="max-h-[260px] w-full">
            <div className="flex flex-col gap-0.5">
              {ordered.map(({ rec, num }) => {
                const selected = rec.call_id === activeId;
                return (
                  <button
                    key={rec.call_id}
                    type="button"
                    onClick={() => {
                      onSelect(rec);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer outline-none",
                      selected
                        ? "bg-[var(--surface-active)] text-[var(--fg)]"
                        : "text-[var(--fg-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--fg)]",
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", statusDotColor(rec.status))} />
                    <span className="w-6 shrink-0 font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">
                      #{num}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className={cn("truncate text-[12px] leading-snug", selected ? "font-medium text-[var(--fg)]" : "text-[var(--fg)]")}>
                        {callTitle(rec)}
                      </span>
                      <span className="truncate font-mono text-[10.5px] text-[var(--fg-subtle)]">
                        {formatClockTime(rec.timestamp)}
                        {rec.model ? ` · ${rec.model}` : ""}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">
                      {formatDuration(rec.duration_ms ?? rec.elapsed_ms)}
                    </span>
                    <span className="inline-flex w-3.5 shrink-0 justify-end text-[var(--accent)]">
                      {selected && <Icon name="check" size={12} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </ScrollBox>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

let connectStarted = false;

function SidebarApp() {
  useLang();
  const [snapshot, setSnapshot] = useState<TelemetrySnapshot | null>(null);
  const [observedAt, setObservedAt] = useState(() => performance.now());
  const [selectedId, setSelectedId] = useState("");
  const [project, setProject] = useState("");
  const [follow, setFollow] = useState(true);
  const [focusHint, setFocusHint] = useState<TelemetrySnapshot["focus"]>(null);
  const [connectError, setConnectError] = useState("");
  const [error, setError] = useState("");
  const [cancellingJobs, setCancellingJobs] = useState<Set<string>>(() => new Set());

  const detailCache = useCallDetailCache(app);
  const busyRef = useRef(false);
  const seqRef = useRef(0);
  const timerRef = useRef(0);
  const selectedRef = useRef("");
  const followRef = useRef(true);
  followRef.current = follow;

  const { byId, groups, sessionKeys, projects } = useMemo(() => {
    const map = new Map<string, TelemetryRecord>();
    const grp = new Map<string, TelemetryRecord[]>();
    const records = [...(snapshot?.active_calls || []), ...(snapshot?.history || [])];
    const skMap = buildThreadToSessionMap(records);
    const projSet = new Set<string>();
    for (const r of records) {
      if (map.has(r.call_id)) continue;
      map.set(r.call_id, r);
      projSet.add(projectOf(r));
      const sid = resolveLogicalSessionId(r, skMap);
      const list = grp.get(sid) || [];
      list.push(r);
      grp.set(sid, list);
    }
    return { byId: map, groups: grp, sessionKeys: skMap, projects: [...projSet] };
  }, [snapshot]);

  const allRecords = useMemo(() => [...byId.values()], [byId]);

  const visibleRecords = useMemo(
    () => allRecords.filter((r) => !project || projectOf(r) === project),
    [allRecords, project],
  );

  const focusMatchedRec = useMemo(() => {
    if (!hasValidFocus(focusHint)) return undefined;
    return allRecords.find((r) =>
      focusHint!.thread_id
        ? r.thread_id === focusHint!.thread_id
        : focusHint!.session_key
          ? r.session_key === focusHint!.session_key && (!focusHint!.project || r.project === focusHint!.project)
          : r.project === focusHint!.project,
    );
  }, [allRecords, focusHint]);

  const activeRec = useMemo(() => {
    if (focusMatchedRec) return focusMatchedRec;
    const cur = byId.get(selectedId);
    if (cur && visibleRecords.includes(cur)) {
      if (follow && !isLive(cur.status) && visibleRecords[0] && visibleRecords[0].call_id !== cur.call_id) {
        return visibleRecords[0];
      }
      return cur;
    }
    return visibleRecords[0];
  }, [byId, visibleRecords, selectedId, follow, focusMatchedRec]);

  selectedRef.current = activeRec?.call_id || "";

  useEffect(() => {
    if (focusHint && focusMatchedRec) {
      if (project && projectOf(focusMatchedRec) !== project) setProject("");
      setSelectedId(focusMatchedRec.call_id);
      setFollow(false);
      setFocusHint(null);
    }
  }, [focusHint, focusMatchedRec, project]);

  useEffect(() => {
    if (activeRec) void detailCache.load(activeRec);
  }, [activeRec?.call_id, detailCache]);

  const poll = useCallback(async () => {
    window.clearTimeout(timerRef.current);
    if (busyRef.current || document.hidden) return;
    busyRef.current = true;
    const seq = ++seqRef.current;
    let activeLen = 0;
    try {
      const data = await callTool<TelemetrySnapshot>(app, "codex_get_telemetry", { limit: 60 });
      if (seq !== seqRef.current) return;
      activeLen = data.active_calls.length;
      setError("");
      setSnapshot(data);
      setObservedAt(performance.now());
      const cur = [...data.active_calls, ...data.history].find((r) => r.call_id === selectedRef.current);
      if (cur) await detailCache.syncLive(cur);
    } catch (err) {
      if (seq === seqRef.current) setError(String(err));
    } finally {
      busyRef.current = false;
      if (!document.hidden) {
        timerRef.current = window.setTimeout(() => void poll(), activeLen > 0 ? 1000 : 3400);
      }
    }
  }, [detailCache]);

  const connectHost = useCallback(async () => {
    if (connectStarted) return;
    connectStarted = true;
    setConnectError("");
    try {
      await app.connect();
      applyThemeFromContext(app.getHostContext());
      void poll();
    } catch (err) {
      connectStarted = false;
      setConnectError(err ? `${t("connectFailed")}: ${String(err)}` : t("connectFailed"));
    }
  }, [poll]);

  useEffect(() => {
    app.ontoolinput = ({ arguments: args }) => {
      const hint = args as TelemetrySnapshot["focus"];
      if (hasValidFocus(hint)) setFocusHint(hint);
    };
    app.ontoolresult = (result) => {
      const data = extractStructuredPayload<TelemetrySnapshot>(result);
      if (data?.active_calls) {
        seqRef.current += 1;
        if (followRef.current && hasValidFocus(data.focus)) setFocusHint(data.focus);
        setSnapshot(data);
        setObservedAt(performance.now());
      }
    };
    app.ontoolcancelled = ({ reason }) => setError(reason || t("cancelled"));
    app.onhostcontextchanged = applyThemeFromContext;

    const onVis = () => {
      if (document.hidden) window.clearTimeout(timerRef.current);
      else void poll();
    };
    document.addEventListener("visibilitychange", onVis);

    void connectHost();

    return () => {
      window.clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [connectHost, poll]);

  const pickRecord = (rec: TelemetryRecord) => {
    if (project && projectOf(rec) !== project) setProject("");
    setSelectedId(rec.call_id);
    setFollow(false);
    setFocusHint(null);
  };

  const handleCancel = async (jobId: string) => {
    setCancellingJobs((prev) => new Set(prev).add(jobId));
    try {
      const res = await callTool<{ status?: string; error?: string }>(app, "codex_cancel_task", { job_id: jobId });
      if (res?.error) {
        pushToast(res.error, "err");
      } else if (res?.status === "completed" || res?.status === "failed") {
        pushToast(t("cancelAlreadyDone"), "info");
      } else {
        pushToast(t("cancelledToast"), "info");
      }
      await poll();
    } catch (err) {
      pushToast(String(err), "err");
    } finally {
      setCancellingJobs((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  };

  const jobs = snapshot?.active_calls || [];
  const activeSid = activeRec ? resolveLogicalSessionId(activeRec, sessionKeys) : "";
  const turns = activeSid
    ? [...(groups.get(activeSid) || [])].sort(
        (a, b) => (a.timestamp || "").localeCompare(b.timestamp || "") || a.call_id.localeCompare(b.call_id),
      )
    : [];
  const activeTurnIdx = activeRec ? turns.findIndex((r) => r.call_id === activeRec.call_id) : -1;
  const filteredSessions = [...groups.entries()].filter(([, rs]) =>
    rs.some((r) => !project || projectOf(r) === project),
  );
  const projectLabel = (key: string) => (key === GENERAL_PROJECT ? t("projectGeneral") : key);
  const isCancelling = Boolean(activeRec?.job_id && cancellingJobs.has(activeRec.job_id));

  const projectOptions = [
    { value: "", label: t("allProjects") },
    ...projects.map((p) => ({ value: p, label: projectLabel(p) })),
  ];

  const sessionOptions = filteredSessions.map(([sid, [first]]) => ({
    value: sid,
    label: `${projectLabel(projectOf(first))} · ${first.session_key || callTitle(first).slice(0, 28) || first.model}`,
  }));

  return (
    <TooltipProvider>
      <div className="flex h-screen flex-col overflow-hidden bg-[var(--bg)] text-[var(--fg)]">
        {/* Clean Minimalist Header */}
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "h-2 w-2 shrink-0 rounded-full",
                jobs.length > 0 ? "bg-[var(--accent)] animate-pulse-ring" : "bg-[var(--ok)]",
              )}
            />
            <span className="text-[13px] font-semibold tracking-tight text-[var(--fg)]">{t("liveTitleShort")}</span>
            {jobs.length > 0 && (
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--accent-soft)] px-1.5 font-mono text-[10.5px] font-medium tabular-nums text-[var(--accent)]">
                {jobs.length}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {activeRec?.thread_id && (
              <Tip content={t("copyThread")}>
                <ActionButton
                  icon="copy"
                  title={t("copyThread")}
                  variant="ghost"
                  size="iconRoundSm"
                  onClick={async () => {
                    const ok = await copyText(activeRec.thread_id!);
                    if (ok) pushToast(t("copied", { label: "Thread ID" }), "ok");
                    else pushToast(t("clipboardUnavailable", { label: "Thread ID", value: activeRec.thread_id! }), "err");
                    return ok;
                  }}
                />
              </Tip>
            )}
            <Tip content={t("refresh")}>
              <ActionButton
                icon="refresh"
                title={t("refresh")}
                variant="ghost"
                size="iconRoundSm"
                onClick={async () => {
                  await poll();
                  return true;
                }}
              />
            </Tip>
            <Tip content={follow ? t("followOnTip") : t("followOffTip")}>
              <button
                type="button"
                aria-pressed={follow}
                aria-label={t("follow")}
                onClick={() => {
                  setFollow((v) => {
                    const next = !v;
                    if (next) setSelectedId("");
                    else if (activeRec?.call_id) setSelectedId(activeRec.call_id);
                    return next;
                  });
                }}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40",
                  follow
                    ? "border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--fg)] hover:bg-[var(--surface-3)]"
                    : "border-transparent bg-transparent text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-muted)]",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full transition-colors",
                    follow ? "bg-[var(--ok)]" : "bg-[var(--fg-subtle)]/50",
                  )}
                />
                <span>{t("follow")}</span>
              </button>
            </Tip>
          </div>
        </header>

        {/* Scrollable Body with Radix ScrollArea */}
        <ScrollBox className="min-h-0 flex-1 w-full">
          <main className="flex w-full min-w-0 flex-col gap-3 overflow-x-hidden px-3.5 py-3">
            {connectError && (
              <ErrorBanner className="justify-between">
                <div className="flex min-w-0 items-center gap-2">
                  <Icon name="alertCircle" size={14} />
                  <span className="truncate">{connectError}</span>
                </div>
                <Button size="xs" onClick={() => void connectHost()}>
                  <Icon name="refresh" size={11} />
                  <span>{t("retryConnect")}</span>
                </Button>
              </ErrorBanner>
            )}

            {error && (
              <ErrorBanner>
                <Icon name="alertCircle" size={14} />
                <span>{error}</span>
              </ErrorBanner>
            )}

            {/* Concurrent Active Jobs Switcher (Unified Overview Card) */}
            {jobs.length >= 2 && (
              <nav
                className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]"
                aria-label={t("concurrent")}
              >
                {jobs.map((r) => {
                  const selected = activeRec?.call_id === r.call_id;
                  return (
                    <button
                      key={r.call_id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => pickRecord(r)}
                      className={cn(
                        "flex w-full min-w-0 items-center gap-2 px-3.5 py-2 text-left text-[12px] transition-colors cursor-pointer outline-none",
                        selected
                          ? "bg-[var(--surface-2)] text-[var(--fg)]"
                          : "text-[var(--fg-muted)] hover:bg-[var(--surface-2)]/65",
                      )}
                    >
                      <StatusPill status={r.status} plain />
                      <span className="min-w-0 flex-1 truncate">
                        {projectLabel(projectOf(r))} · <span className="font-mono text-[11.5px]">{r.model}</span>
                      </span>
                      <time className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">
                        {formatDuration(r.elapsed_ms)}
                      </time>
                    </button>
                  );
                })}
              </nav>
            )}

            {/* Powertools-Style Pill Dropdown Filters */}
            {allRecords.length > 0 && (
              <div className="flex items-center gap-2">
                <SelectDropdown
                  value={project}
                  onValueChange={(next) => {
                    setProject(next);
                    setSelectedId("");
                    setFollow(true);
                    setFocusHint(null);
                  }}
                  options={projectOptions}
                  ariaLabel={t("projectSelector")}
                  size="xs"
                  className="max-w-[136px] shrink-0"
                />
                {sessionOptions.length > 0 && (
                  <SelectDropdown
                    value={activeSid}
                    onValueChange={(sid) => {
                      const first = groups.get(sid)?.[0];
                      if (first) pickRecord(first);
                    }}
                    options={sessionOptions}
                    ariaLabel={t("sessionSelector")}
                    size="xs"
                    className="min-w-0 flex-1"
                  />
                )}
              </div>
            )}

            {/* Unified Native-Overview-Style Active Call Card */}
            {activeRec ? (
              <OverviewCallCard
                key={activeRec.call_id}
                app={app}
                record={activeRec}
                cache={detailCache}
                observedAt={observedAt}
                isCancelling={isCancelling}
                headerRight={
                  <>
                    <TurnStepper
                      turns={turns}
                      activeIdx={activeTurnIdx}
                      activeId={activeRec.call_id}
                      onSelect={pickRecord}
                    />
                    {isLive(activeRec.status) && activeRec.job_id && (
                      <Button
                        variant="danger"
                        size="xs"
                        disabled={isCancelling || activeRec.status === "cancelling"}
                        onClick={() => void handleCancel(activeRec.job_id!)}
                      >
                        <Icon name="stop" size={10} />
                        <span>{isCancelling ? t("cancelling") : t("cancel")}</span>
                      </Button>
                    )}
                  </>
                }
              />
            ) : (
              <Card className="rounded-2xl">
                <EmptyState icon="radio">{snapshot ? t("noSelection") : t("syncing")}</EmptyState>
              </Card>
            )}
          </main>
        </ScrollBox>

        <ToastHost />
      </div>
    </TooltipProvider>
  );
}

createRoot(document.getElementById("app")!).render(<SidebarApp />);
