import type { App } from "@modelcontextprotocol/ext-apps";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  callTitle,
  callTool,
  copyText,
  formatClockTime,
  formatDuration,
  formatTokens,
  isLive,
  openFileInAuxPane,
  splitFilePath,
} from "../api";
import { t } from "../i18n";
import { Icon, stepKindIconName, type IconName } from "../icons";
import { formatStepLabel } from "../lib/markdown";
import { cn } from "../lib/utils";
import type { CallStep, CallView, ChangedFile } from "../types";
import {
  Accordion,
  ActionButton,
  Button,
  DiffView,
  EffortBars,
  ErrorBanner,
  LiveClock,
  MarkdownView,
  Pill,
  ProviderBadge,
  ScrollBox,
  SegmentedControl,
  StatusPill,
  TokenVial,
  pushToast,
} from "./Primitives";

export interface DetailCacheController {
  getMerged: (rec: CallView) => CallView;
  isLoading: (id: string) => boolean;
  getError: (id: string) => string | undefined;
  hasCached: (id: string) => boolean;
  load: (rec: CallView, force?: boolean) => Promise<void>;
  syncLive: (rec: CallView) => Promise<void>;
  clear: () => void;
}

const MAX_CACHE_ENTRIES = 40;
const TERMINAL_RETRY_DELAYS = [250, 500, 900, 1400];

export function useCallDetailCache(app: App): DetailCacheController {
  const cacheRef = useRef<Map<string, CallView>>(new Map());
  const pendingRef = useRef<Set<string>>(new Set());
  const queuedForceRef = useRef<Map<string, CallView>>(new Map());
  const retryCountsRef = useRef<Map<string, number>>(new Map());
  const retryTimersRef = useRef<Map<string, number>>(new Map());
  const errRef = useRef<Map<string, string>>(new Map());
  const genRef = useRef(0);
  const [version, setVersion] = useState(0);

  const notify = useCallback(() => setVersion((n) => n + 1), []);

  useEffect(
    () => () => {
      retryTimersRef.current.forEach((tId) => window.clearTimeout(tId));
      retryTimersRef.current.clear();
    },
    [],
  );

  const load = useCallback(
    async (rec: CallView, force = false) => {
      const id = rec.call_id;
      if (!id || rec.has_full_detail === false) return;
      const cached = cacheRef.current.get(id);
      const staleTerminal = Boolean(cached && !isLive(rec.status) && isLive(cached.status));
      const shouldForce = force || staleTerminal;

      if (pendingRef.current.has(id)) {
        if (shouldForce) queuedForceRef.current.set(id, rec);
        return;
      }
      if (!shouldForce && (cached || errRef.current.has(id))) return;

      const prevRetryTimer = retryTimersRef.current.get(id);
      if (prevRetryTimer) {
        window.clearTimeout(prevRetryTimer);
        retryTimersRef.current.delete(id);
      }
      if (force && errRef.current.has(id)) {
        retryCountsRef.current.delete(id);
      }

      const gen = genRef.current;
      pendingRef.current.add(id);
      if (!cached) notify();
      try {
        const detail = await callTool<CallView>(app, "codex_app_call_detail", { call_id: id });
        if (genRef.current !== gen) return;
        if (detail.call_id && detail.call_id !== id) throw new Error(t("requestFailed"));
        cacheRef.current.delete(id);
        cacheRef.current.set(id, detail);
        if (cacheRef.current.size > MAX_CACHE_ENTRIES) {
          const oldest = cacheRef.current.keys().next().value;
          if (oldest) cacheRef.current.delete(oldest);
        }
        errRef.current.delete(id);
        const callerTerminal = !isLive(rec.status) && Boolean(rec.status && rec.status !== "idle");
        if (callerTerminal && isLive(detail.status)) {
          const attempt = retryCountsRef.current.get(id) || 0;
          if (attempt < TERMINAL_RETRY_DELAYS.length) {
            retryCountsRef.current.set(id, attempt + 1);
            const delay = TERMINAL_RETRY_DELAYS[attempt];
            const timerId = window.setTimeout(() => {
              retryTimersRef.current.delete(id);
              if (genRef.current === gen) void load(rec, true);
            }, delay);
            retryTimersRef.current.set(id, timerId);
          } else {
            errRef.current.set(id, t("loadingDetail"));
          }
        } else {
          retryCountsRef.current.delete(id);
        }
      } catch (err) {
        if (genRef.current === gen) errRef.current.set(id, String(err));
      } finally {
        if (genRef.current === gen) {
          pendingRef.current.delete(id);
          notify();
          const queued = queuedForceRef.current.get(id);
          if (queued) {
            queuedForceRef.current.delete(id);
            void load(queued, true);
          }
        }
      }
    },
    [app, notify],
  );

  const syncLive = useCallback(
    async (rec: CallView) => {
      const id = rec.call_id;
      if (!id) return;
      const cached = cacheRef.current.get(id);
      if (cached && (isLive(rec.status) || isLive(cached.status))) {
        await load(rec, true);
      }
    },
    [load],
  );

  const getMerged = useCallback((rec: CallView): CallView => {
    const id = rec.call_id || "";
    const detail = cacheRef.current.get(id);
    if (!detail || rec.has_full_detail === false) return rec;
    const recTerminal = !isLive(rec.status) && Boolean(rec.status && rec.status !== "idle");
    const detailStaleLive = recTerminal && isLive(detail.status);
    if (detailStaleLive) {
      return {
        ...detail,
        ...rec,
        prompt: detail.prompt || rec.prompt,
        auth_audit: rec.auth_audit || detail.auth_audit,
        summary: rec.summary || rec.summary_preview || detail.summary,
        steps: rec.steps?.length ? rec.steps : detail.steps,
        plan: rec.plan?.length ? rec.plan : detail.plan,
        changed_files: rec.changed_files?.length ? rec.changed_files : detail.changed_files,
        diff_stat: rec.diff_stat || detail.diff_stat,
        token_usage: rec.token_usage || detail.token_usage,
      };
    }
    return {
      ...rec,
      ...detail,
      status: rec.status || detail.status,
      prompt: detail.prompt || rec.prompt,
      auth_audit: detail.auth_audit || rec.auth_audit,
      summary: detail.summary || rec.summary,
      token_usage: detail.token_usage || rec.token_usage,
      steps: detail.steps?.length ? detail.steps : rec.steps,
      plan: detail.plan?.length ? detail.plan : rec.plan,
      changed_files: detail.changed_files?.length ? detail.changed_files : rec.changed_files,
      diff_stat: detail.diff_stat || rec.diff_stat,
    };
  }, []);

  const clear = useCallback(() => {
    genRef.current += 1;
    cacheRef.current.clear();
    pendingRef.current.clear();
    queuedForceRef.current.clear();
    retryCountsRef.current.clear();
    retryTimersRef.current.forEach((tId) => window.clearTimeout(tId));
    retryTimersRef.current.clear();
    errRef.current.clear();
    notify();
  }, [notify]);

  const isLoading = useCallback((id: string) => pendingRef.current.has(id) && !cacheRef.current.has(id), []);
  const getError = useCallback((id: string) => errRef.current.get(id), []);
  const hasCached = useCallback((id: string) => cacheRef.current.has(id), []);

  void version;
  return useMemo(
    () => ({
      getMerged,
      isLoading,
      getError,
      hasCached,
      load,
      syncLive,
      clear,
    }),
    [getMerged, isLoading, getError, hasCached, load, syncLive, clear],
  );
}

function FileChips({
  app,
  cwd,
  files,
}: {
  app: App;
  cwd: string;
  files?: ChangedFile[];
}) {
  if (!files?.length) return null;
  const open = async (path: string) => {
    const res = await openFileInAuxPane(app, cwd, path);
    if (res.opened) pushToast(t("openedFileView"), "ok");
    else if (res.copied) pushToast(t("copied", { label: "Path" }), "info");
    else pushToast(t("clipboardUnavailable", { label: "Path", value: res.displayPath }), "err", 5000);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {files.map((f) => {
        const { dir, name } = splitFilePath(f.path);
        const s = f.status.toUpperCase();
        const badge = f.status === "??" ? "A" : s.slice(0, 1) || "M";
        const badgeTone =
          s.includes("A") || f.status === "??"
            ? "bg-[var(--ok-soft)] text-[var(--ok-text)]"
            : s.includes("D")
              ? "bg-[var(--danger-soft)] text-[var(--danger-text)]"
              : "bg-[var(--warn-soft)] text-[var(--warn-text)]";
        return (
          <button
            key={f.path}
            type="button"
            title={t("openFileTitle", { path: f.path })}
            onClick={() => void open(f.path)}
            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-3)] cursor-pointer"
          >
            <span className={cn("inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-semibold", badgeTone)}>
              {badge}
            </span>
            <span className="truncate">
              {dir && <span className="text-[var(--fg-subtle)]">{dir}</span>}
              <span>{name}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function StepRow({
  step,
  cwd,
  onExpand,
}: {
  step: CallStep;
  cwd?: string;
  onExpand: () => void;
}) {
  const [open, setOpen] = useState(false);
  const st = step.status || "done";
  const isMarkdownStep = step.kind === "agentMessage" || step.kind === "reasoning" || step.kind === "plan";
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) onExpand();
  };
  const displayLabel = formatStepLabel(step.label, step.kind) || step.kind;
  return (
    <div className="border-b border-[var(--border)] last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-[12px] transition-colors hover:bg-[var(--surface-2)]/70 cursor-pointer outline-none"
      >
        <span
          className={cn(
            "inline-flex shrink-0",
            st === "running"
              ? "text-[var(--accent)]"
              : st === "error"
                ? "text-[var(--danger)]"
                : "text-[var(--ok)]",
          )}
          title={t(st === "running" ? "running" : st === "error" ? "failed" : "stepDone")}
        >
          <Icon
            name={st === "running" ? "loader" : st === "error" ? "xCircle" : "checkCircle"}
            size={13}
            className={st === "running" ? "animate-spin" : ""}
          />
        </span>
        <span className="inline-flex shrink-0 text-[var(--fg-subtle)]">
          <Icon name={stepKindIconName(step.kind)} size={12} />
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-[var(--fg)]" title={displayLabel}>
          {displayLabel}
        </span>
        {step.duration_ms != null && (
          <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--fg-subtle)]">
            {formatDuration(step.duration_ms)}
          </span>
        )}
        {step.ts && (
          <time className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--fg-subtle)]">
            {formatClockTime(step.ts)}
          </time>
        )}
        <Icon
          name="chevronRight"
          size={12}
          className={cn("text-[var(--fg-subtle)] transition-transform duration-150", open && "rotate-90")}
        />
      </button>
      {open && (
        <div className="px-2.5 pb-2.5">
          {isMarkdownStep && step.detail ? (
            <div className="max-h-[220px] overflow-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
              <MarkdownView source={step.detail} cwd={cwd} />
            </div>
          ) : (
            <pre className="code-pre max-h-[200px]">{step.detail || t("noDetail")}</pre>
          )}
        </div>
      )}
    </div>
  );
}

function ExecutionSection({
  rec,
  onEnsureDetail,
}: {
  rec: CallView;
  onEnsureDetail: () => void;
}) {
  const plan = rec.plan || [];
  const steps = rec.steps || [];

  return (
    <div className="flex flex-col gap-2.5">
      {plan.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--fg-muted)]">{t("planList")}</span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">
              {plan.filter((p) => p.status === "completed").length}/{plan.length}
            </span>
          </div>
          {rec.plan_explanation && <MarkdownView source={rec.plan_explanation} cwd={rec.git_root || rec.cwd} />}
          <ol className="m-0 flex list-none flex-col gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
            {plan.map((p, idx) => {
              const state = p.status === "completed" || p.status === "inProgress" ? p.status : "pending";
              return (
                <li
                  key={idx}
                  className={cn(
                    "flex items-start gap-2 rounded-lg px-2 py-1 text-[12px]",
                    state === "inProgress"
                      ? "bg-[var(--surface-2)] text-[var(--fg)] font-medium"
                      : state === "completed"
                        ? "text-[var(--fg-subtle)]"
                        : "text-[var(--fg-muted)]",
                  )}
                >
                  <span
                    className={cn(
                      "mt-[2px] inline-flex shrink-0",
                      state === "completed"
                        ? "text-[var(--ok)]"
                        : state === "inProgress"
                          ? "text-[var(--accent)]"
                          : "text-[var(--fg-subtle)]",
                    )}
                  >
                    <Icon
                      name={state === "completed" ? "checkCircle" : state === "inProgress" ? "loader" : "circle"}
                      size={12}
                      className={state === "inProgress" ? "animate-spin" : ""}
                    />
                  </span>
                  <span>{p.step}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="text-[12px] font-medium text-[var(--fg-muted)]">{t("stepList")}</span>
        <span className="font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">{steps.length}</span>
      </div>
      {steps.length > 0 ? (
        <div className="w-full min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <ScrollBox className="max-h-[340px] w-full">
            <div className="w-full min-w-0">
              {steps.map((step, i) => (
                <StepRow key={step.id || `${step.ts}-${i}`} step={step} cwd={rec.git_root || rec.cwd} onExpand={onEnsureDetail} />
              ))}
            </div>
          </ScrollBox>
        </div>
      ) : (
        <p className="m-0 text-[12px] text-[var(--fg-subtle)]">
          {isLive(rec.status) ? t("waitingFirstStep") : t("noSteps")}
        </p>
      )}
    </div>
  );
}

export function AuthAuditBadge({
  rec,
}: {
  rec: CallView;
}) {
  const aa = rec.auth_audit;
  if (!aa?.verified) return null;

  const authLabel =
    aa.trigger_kind === "slash_team"
      ? t("authTriggerTeam")
      : aa.trigger_kind === "slash_team_review"
        ? t("authTriggerReview")
        : t("authTriggerNatural");
  const authTitle = aa.user_instruction_excerpt ? `${t("authExcerptPrefix")}${aa.user_instruction_excerpt}` : authLabel;

  return (
    <Pill tone="ok" title={authTitle}>
      <Icon name="shieldCheck" size={11} />
      {authLabel}
    </Pill>
  );
}

function SnapshotChip({
  snapshotRef,
  compact = false,
}: {
  snapshotRef?: string | null;
  compact?: boolean;
}) {
  if (!snapshotRef) return null;
  const snapShort =
    snapshotRef.match(/[a-f0-9]{7,}/i)?.[0].slice(0, 7) ||
    snapshotRef.split("/").pop()?.slice(-7) ||
    "";
  if (!snapShort) return null;

  const handleCopy = async () => {
    const ok = await copyText(snapshotRef);
    if (ok) pushToast(t("copied", { label: `${t("snapshotCopied")} (${snapShort})` }), "ok");
    else pushToast(t("clipboardUnavailable", { label: t("snapshotCopied"), value: snapshotRef }), "err");
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => void handleCopy()}
        title={t("snapshotCopyTip", { ref: snapShort })}
        className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-mono text-[11.5px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer outline-none"
      >
        <Icon name="gitCommit" size={11} className="text-[var(--fg-subtle)]" />
        <span>snap {snapShort}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={t("snapshotCopyTip", { ref: snapShort })}
      className="inline-flex h-5 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2 font-mono text-[11px] text-[var(--fg-muted)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-3)] hover:text-[var(--fg)] cursor-pointer outline-none"
    >
      <Icon name="gitCommit" size={11} />
      <span>snap {snapShort}</span>
    </button>
  );
}

function PromptContent({
  rec,
  rawMode,
  onRawModeChange,
}: {
  rec: CallView;
  rawMode: boolean;
  onRawModeChange: (raw: boolean) => void;
}) {
  const fullText = rec.prompt || rec.prompt_preview || "";

  const copyPrompt = async () => {
    const ok = await copyText(fullText);
    if (ok) pushToast(t("copied", { label: "Prompt" }), "ok");
    else pushToast(t("clipboardUnavailable", { label: "Prompt", value: fullText.slice(0, 120) }), "err");
    return ok;
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        {fullText ? (
          <SegmentedControl
            size="sm"
            value={rawMode ? "raw" : "preview"}
            onChange={(v) => onRawModeChange(v === "raw")}
            options={[
              { value: "preview", label: t("previewRendered") },
              { value: "raw", label: t("rawPrompt") },
            ]}
          />
        ) : (
          <span className="text-[11.5px] text-[var(--fg-subtle)]">
            {!rec.prompt && rec.prompt_preview ? t("previewOnly") : ""}
          </span>
        )}
        {fullText && (
          <ActionButton
            icon="copy"
            label={rec.prompt ? t("copyFull") : t("copyPreview")}
            doneLabel={t("copiedShort")}
            onClick={copyPrompt}
          />
        )}
      </div>

      {fullText && !rawMode ? (
        <MarkdownView source={fullText} cwd={rec.git_root || rec.cwd} />
      ) : (
        <pre className="code-pre max-h-64">{fullText || t("noPrompt")}</pre>
      )}
    </div>
  );
}

function TokenStrip({ rec }: { rec: CallView }) {
  const u = rec.token_usage;
  if (!u || typeof u !== "object") return null;
  const total = Number(u.total_tokens || 0);
  const input = Number(u.input_tokens || 0);
  const cached = Number(u.cached_input_tokens || 0);
  const output = Number(u.output_tokens || 0);
  const reasoning = Number(u.reasoning_output_tokens || 0);
  return (
    <div className="flex flex-col gap-1.5 border-t border-[var(--border)] pt-2.5">
      <TokenVial usage={{ input_tokens: input, cached_input_tokens: cached, output_tokens: output }} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">
        <span>
          {t("tokensTotal")} <strong className="text-[var(--fg)]">{total.toLocaleString()}</strong>
        </span>
        <span>
          {t("tokensInput")} {input.toLocaleString()}
        </span>
        <span>
          {t("tokensCached")} {cached.toLocaleString()}
        </span>
        <span>
          {t("tokensOutput")} {output.toLocaleString()}
        </span>
        {reasoning > 0 && (
          <span>
            {t("tokensReasoning")} {reasoning.toLocaleString()}
          </span>
        )}
      </div>
    </div>
  );
}

interface CallDetailsViewProps {
  app: App;
  record: CallView;
  cache: DetailCacheController;
  mode?: "full" | "compact-tabbed";
  showCopyThread?: boolean;
}

export function CallDetailsView({
  app,
  record,
  cache,
  mode = "full",
  showCopyThread = false,
}: CallDetailsViewProps) {
  const rec = cache.getMerged(record);
  const id = rec.call_id || "input";
  const loading = cache.isLoading(id);
  const err = cache.getError(id);

  const [promptOpen, setPromptOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(
    mode === "full" && !isLive(rec.status) && Boolean(rec.summary || rec.summary_preview),
  );
  const [diffOpen, setDiffOpen] = useState(false);
  const [rawPrompt, setRawPrompt] = useState(false);
  const [inlineTab, setInlineTab] = useState<"progress" | "prompt" | "output">(
    isLive(rec.status) ? "progress" : "output",
  );
  const manualTabRef = useRef(false);
  const wasLiveRef = useRef(isLive(rec.status));

  useEffect(() => {
    const liveNow = isLive(rec.status);
    if (wasLiveRef.current && !liveNow) {
      if (!manualTabRef.current) setInlineTab("output");
      if (record.call_id && cache.hasCached(record.call_id)) {
        void cache.load(record, true);
      }
    } else if (!wasLiveRef.current && liveNow) {
      manualTabRef.current = false;
      setInlineTab("progress");
    }
    wasLiveRef.current = liveNow;
  }, [rec.status, record, cache]);

  const ensureDetail = useCallback(() => {
    void cache.load(record);
  }, [cache, record]);

  const filesCount = Number(rec.changed_files_count ?? rec.changed_files?.length ?? 0);
  const gitBar =
    rec.git_branch || rec.git_snapshot_ref || (rec.changed_files && rec.changed_files.length > 0) ? (
      <div className="flex flex-wrap items-center gap-1.5">
        {rec.git_branch && (
          <Pill className="font-mono">
            <Icon name="gitBranch" size={11} />
            {rec.git_branch}
          </Pill>
        )}
        <SnapshotChip snapshotRef={rec.git_snapshot_ref} />
        {filesCount > 0 && <span className="text-[11.5px] text-[var(--fg-subtle)]">{t("filesChanged", { n: filesCount })}</span>}
        <FileChips app={app} cwd={rec.git_root || rec.cwd || ""} files={rec.changed_files} />
      </div>
    ) : null;

  const statusMeta = (
    <>
      {loading && (
        <div className="flex items-center gap-1.5 text-[12px] text-[var(--fg-subtle)]">
          <Icon name="loader" size={13} className="animate-spin" />
          <span>{t("loadingDetail")}</span>
        </div>
      )}
      {err && (
        <ErrorBanner className="justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Icon name="alertCircle" size={14} />
            <span className="truncate">{err}</span>
          </div>
          <Button size="xs" onClick={() => void cache.load(record, true)}>
            {t("retryDetail")}
          </Button>
        </ErrorBanner>
      )}
      {rec.error && (
        <ErrorBanner className="items-start">
          <Icon name="alertCircle" size={14} className="mt-0.5" />
          <span className="font-mono text-[11.5px] break-all leading-relaxed">{rec.error}</span>
        </ErrorBanner>
      )}
    </>
  );

  if (mode === "compact-tabbed") {
    const activeSub = inlineTab;
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <SegmentedControl
            size="sm"
            value={activeSub}
            onChange={(next) => {
              manualTabRef.current = true;
              setInlineTab(next);
              ensureDetail();
            }}
            options={[
              { value: "progress", label: t("tabProgress"), badge: rec.steps?.length || undefined },
              { value: "output", label: t("tabOutput"), badge: filesCount || undefined },
              { value: "prompt", label: t("tabPrompt") },
            ]}
          />
          {rec.thread_id && (
            <ActionButton
              icon="copy"
              label="Thread"
              doneLabel={t("copiedShort")}
              variant="ghost"
              size="xs"
              onClick={async () => {
                const ok = await copyText(rec.thread_id!);
                if (ok) pushToast(t("copied", { label: "Thread ID" }), "ok");
                else pushToast(t("clipboardUnavailable", { label: "Thread ID", value: rec.thread_id! }), "err");
                return ok;
              }}
            />
          )}
        </div>

        {statusMeta}

        <ScrollBox className="max-h-[360px]">
          <div className="pr-1">
            {activeSub === "progress" && <ExecutionSection rec={rec} onEnsureDetail={ensureDetail} />}
            {activeSub === "prompt" && (
              <PromptContent rec={rec} rawMode={rawPrompt} onRawModeChange={setRawPrompt} />
            )}
            {activeSub === "output" && (
              <div className="flex flex-col gap-2.5">
                {gitBar}
                {rec.summary || rec.summary_preview ? (
                  <MarkdownView source={rec.summary || rec.summary_preview || ""} cwd={rec.git_root || rec.cwd} />
                ) : (
                  <p className="m-0 text-[12px] text-[var(--fg-subtle)]">{t("noOutput")}</p>
                )}
                {rec.diff_stat && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[12px] font-medium text-[var(--fg-muted)]">{t("tabDiff")}</span>
                    <DiffView diffStat={rec.diff_stat} />
                  </div>
                )}
              </div>
            )}
          </div>
        </ScrollBox>

        <TokenStrip rec={rec} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {gitBar}
      {statusMeta}

      <Accordion
        open={promptOpen}
        onToggle={(next) => {
          setPromptOpen(next);
          if (next) ensureDetail();
        }}
        header={
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Icon name="fileText" size={13} className="text-[var(--fg-subtle)]" />
            <span className="text-[12.5px] font-medium text-[var(--fg)]">Prompt</span>
            <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--fg-muted)]">{callTitle(rec)}</span>
            <AuthAuditBadge rec={rec} />
          </div>
        }
      >
        <PromptContent rec={rec} rawMode={rawPrompt} onRawModeChange={setRawPrompt} />
      </Accordion>

      <ExecutionSection rec={rec} onEnsureDetail={ensureDetail} />

      {(rec.summary || rec.summary_preview) && (
        <Accordion
          open={summaryOpen}
          onToggle={(next) => {
            setSummaryOpen(next);
            if (next) ensureDetail();
          }}
          header={
            <div className="flex items-center gap-2">
              <Icon name="message" size={13} className="text-[var(--fg-subtle)]" />
              <span className="text-[12.5px] font-medium text-[var(--fg)]">{t("tabSummary")}</span>
            </div>
          }
        >
          <MarkdownView source={rec.summary || rec.summary_preview || ""} cwd={rec.git_root || rec.cwd} />
        </Accordion>
      )}

      {rec.diff_stat && (
        <Accordion
          open={diffOpen}
          onToggle={setDiffOpen}
          header={
            <div className="flex items-center gap-2">
              <Icon name="fileDiff" size={13} className="text-[var(--fg-subtle)]" />
              <span className="text-[12.5px] font-medium text-[var(--fg)]">{t("tabDiff")}</span>
            </div>
          }
        >
          <DiffView diffStat={rec.diff_stat} />
        </Accordion>
      )}

      <TokenStrip rec={rec} />

      {showCopyThread && rec.thread_id && (
        <div className="flex items-center">
          <ActionButton
            icon="copy"
            label={`${t("copyThread")} (${rec.thread_id.slice(0, 12)}…)`}
            doneLabel={t("copiedShort")}
            onClick={async () => {
              const ok = await copyText(rec.thread_id!);
              if (ok) pushToast(t("copied", { label: "Thread ID" }), "ok");
              else pushToast(t("clipboardUnavailable", { label: "Thread ID", value: rec.thread_id! }), "err");
              return ok;
            }}
          />
        </div>
      )}
    </div>
  );
}

/* ---------------- Antigravity Native Overview-Style Single Card ---------------- */

function OverviewDisclosureRow({
  icon,
  iconClass,
  label,
  count,
  meta,
  preview,
  open,
  onToggle,
  children,
}: {
  icon: IconName;
  iconClass?: string;
  label: string;
  count?: number | string;
  meta?: ReactNode;
  preview?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="w-full min-w-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full min-w-0 items-center gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-2)]/65 cursor-pointer outline-none"
      >
        <Icon name={icon} size={13} className={cn("shrink-0 text-[var(--fg-subtle)]", iconClass)} />
        <span className="shrink-0 text-[12.5px] font-medium text-[var(--fg)]">{label}</span>
        {count !== undefined && (
          <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] px-1.5 font-mono text-[10.5px] tabular-nums text-[var(--fg-muted)]">
            {count}
          </span>
        )}
        {meta}
        <span className="min-w-0 flex-1 truncate text-right text-[11.5px] text-[var(--fg-subtle)]">
          {preview || ""}
        </span>
        <Icon
          name="chevronRight"
          size={13}
          className={cn(
            "shrink-0 text-[var(--fg-subtle)] transition-transform duration-150",
            open && "rotate-90 text-[var(--fg-muted)]",
          )}
        />
      </button>
      {open && (
        <div className="border-t border-[var(--border)]/60 bg-[var(--bg)]/35 px-3.5 py-2.5">{children}</div>
      )}
    </div>
  );
}

interface OverviewCallCardProps {
  app: App;
  record: CallView;
  cache: DetailCacheController;
  observedAt: number;
  isCancelling?: boolean;
  headerRight?: ReactNode;
}

export function OverviewCallCard({
  app,
  record,
  cache,
  observedAt,
  isCancelling = false,
  headerRight,
}: OverviewCallCardProps) {
  const rec = cache.getMerged(record);
  const id = rec.call_id || "input";
  const loading = cache.isLoading(id);
  const err = cache.getError(id);

  const [promptOpen, setPromptOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [rawPrompt, setRawPrompt] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(
    !isLive(rec.status) && Boolean(rec.summary || rec.summary_preview),
  );
  const wasLiveRef = useRef(isLive(rec.status));

  useEffect(() => {
    const liveNow = isLive(rec.status);
    if (wasLiveRef.current && !liveNow) {
      if (rec.summary || rec.summary_preview) setSummaryOpen(true);
      if (record.call_id && cache.hasCached(record.call_id)) {
        void cache.load(record, true);
      }
    }
    wasLiveRef.current = liveNow;
  }, [rec.status, rec.summary, rec.summary_preview, record, cache]);

  const ensureDetail = useCallback(() => {
    void cache.load(record);
  }, [cache, record]);

  const live = isLive(rec.status);
  const steps = rec.steps || [];
  const plan = rec.plan || [];
  const files = rec.changed_files || [];
  const summaryText = rec.summary || rec.summary_preview || "";
  const titleText = callTitle(rec);
  const lastStep = steps.at(-1);
  const latestStepLabel = formatStepLabel(lastStep?.label, lastStep?.kind);
  const heroTitle = live ? latestStepLabel || formatStepLabel(rec.progress_note) || titleText : titleText;

  const snapShort = rec.git_snapshot_ref
    ? rec.git_snapshot_ref.match(/[a-f0-9]{7,}/i)?.[0].slice(0, 7) ||
      rec.git_snapshot_ref.split("/").pop()?.slice(-7)
    : "";

  const metaParts: ReactNode[] = [
    <ProviderBadge key="prov" provider={rec.provider} providerKind={rec.provider_kind} plain />,
  ];
  if (rec.model) {
    metaParts.push(
      <span key="model" className="font-mono text-[var(--fg)]/85">
        {rec.model}
      </span>,
    );
  }
  if (rec.reasoning_effort) {
    metaParts.push(<EffortBars key="effort" effort={rec.reasoning_effort} plain />);
  }
  if (rec.sandbox) {
    metaParts.push(<span key="sandbox">{rec.sandbox}</span>);
  }
  if (rec.git_branch) {
    metaParts.push(
      <span key="branch" className="inline-flex items-center gap-1 font-mono">
        <Icon name="gitBranch" size={11} className="text-[var(--fg-subtle)]" />
        <span>{rec.git_branch}</span>
      </span>,
    );
  }
  if (rec.git_snapshot_ref) {
    metaParts.push(<SnapshotChip key="snap" snapshotRef={rec.git_snapshot_ref} compact />);
  }

  const visibleFiles = showAllFiles ? files : files.slice(0, 4);
  const cwd = rec.git_root || rec.cwd || "";
  const openFile = async (path: string) => {
    const res = await openFileInAuxPane(app, cwd, path);
    if (res.opened) pushToast(t("openedFileView"), "ok");
    else if (res.copied) pushToast(t("copied", { label: "Path" }), "info");
    else pushToast(t("clipboardUnavailable", { label: "Path", value: res.displayPath }), "err", 5000);
  };

  const promptPreview = titleText !== heroTitle ? titleText : "";

  const stepsPreview = latestStepLabel || (live ? t("waitingFirstStep") : t("noSteps"));
  const planDone = plan.filter((p) => p.status === "completed").length;

  const u = rec.token_usage;
  const hasTokens = Boolean(u && typeof u === "object");
  const totalTok = Number(u?.total_tokens || 0);
  const inputTok = Number(u?.input_tokens || 0);
  const cachedTok = Number(u?.cached_input_tokens || 0);
  const outputTok = Number(u?.output_tokens || 0);
  const reasoningTok = Number(u?.reasoning_output_tokens || 0);

  return (
    <div className="w-full min-w-0 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)] animate-enter">
      {/* Block 1: Fused Task Overview Header */}
      <div className="flex flex-col gap-2 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <StatusPill status={isCancelling ? "cancelling" : rec.status} plain />
            <LiveClock
              status={rec.status}
              elapsedMs={rec.elapsed_ms}
              durationMs={rec.duration_ms}
              observedAt={observedAt}
              resetKey={rec.call_id}
              className="text-[var(--fg-subtle)]"
            />
          </div>
          {headerRight && <div className="flex shrink-0 items-center gap-1.5">{headerRight}</div>}
        </div>

        <div
          className="line-clamp-2 text-[13px] font-medium leading-snug text-[var(--fg)] break-words"
          title={heroTitle}
        >
          {heroTitle}
        </div>

        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-[var(--fg-muted)]">
          {metaParts.map((part, idx) => (
            <Fragment key={idx}>
              {idx > 0 && <span className="select-none text-[var(--fg-subtle)]/55">·</span>}
              {part}
            </Fragment>
          ))}
        </div>

        {rec.auth_audit?.verified && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <AuthAuditBadge rec={rec} />
          </div>
        )}

        {loading && (
          <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--fg-subtle)]">
            <Icon name="loader" size={12} className="animate-spin" />
            <span>{t("loadingDetail")}</span>
          </div>
        )}

        {err && (
          <ErrorBanner className="justify-between">
            <div className="flex min-w-0 items-center gap-2">
              <Icon name="alertCircle" size={13} />
              <span className="truncate">{err}</span>
            </div>
            <Button size="xs" onClick={() => void cache.load(record, true)}>
              {t("retryDetail")}
            </Button>
          </ErrorBanner>
        )}

        {rec.error && (
          <ErrorBanner className="items-start">
            <Icon name="alertCircle" size={13} className="mt-0.5 shrink-0" />
            <span className="font-mono text-[11.5px] break-all leading-relaxed">{rec.error}</span>
          </ErrorBanner>
        )}
      </div>

      {/* Block 2: Modified Files (Overview List Style) */}
      {files.length > 0 && (
        <div className="w-full min-w-0">
          <div className="flex items-center justify-between gap-2 px-3.5 pb-1.5 pt-2.5">
            <div className="flex items-center gap-2">
              <Icon name="fileCode" size={13} className="text-[var(--fg-subtle)]" />
              <span className="text-[12px] font-medium text-[var(--fg-muted)]">{t("filesChangedTitle")}</span>
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--surface-2)] px-1.5 font-mono text-[10.5px] tabular-nums text-[var(--fg-muted)]">
                {files.length}
              </span>
            </div>
            {rec.diff_stat && (
              <button
                type="button"
                aria-expanded={diffOpen}
                onClick={() => setDiffOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] text-[var(--fg-subtle)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--fg)] cursor-pointer outline-none"
              >
                <span>{t("diffToggle")}</span>
                <Icon
                  name="chevronRight"
                  size={12}
                  className={cn("transition-transform duration-150", diffOpen && "rotate-90")}
                />
              </button>
            )}
          </div>

          <div className="flex flex-col gap-0.5 px-1.5 pb-2">
            {visibleFiles.map((f) => {
              const { dir, name } = splitFilePath(f.path);
              const s = f.status.toUpperCase();
              const badge = f.status === "??" ? "A" : s.slice(0, 1) || "M";
              const badgeColor =
                s.includes("A") || f.status === "??"
                  ? "text-[var(--ok-text)]"
                  : s.includes("D")
                    ? "text-[var(--danger-text)]"
                    : "text-[var(--warn-text)]";
              return (
                <button
                  key={f.path}
                  type="button"
                  title={t("openFileTitle", { path: f.path })}
                  onClick={() => void openFile(f.path)}
                  className="group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-[var(--surface-2)]/75 cursor-pointer outline-none"
                >
                  <span className={cn("w-3.5 shrink-0 text-center font-mono text-[11px] font-semibold", badgeColor)}>
                    {badge}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">
                    {dir && <span className="text-[var(--fg-subtle)]">{dir}</span>}
                    <span className="text-[var(--fg)]">{name}</span>
                  </span>
                  <Icon
                    name="arrowUpRight"
                    size={11}
                    className="shrink-0 text-[var(--fg-subtle)] opacity-0 transition-opacity group-hover:opacity-100"
                  />
                </button>
              );
            })}
            {files.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllFiles((v) => !v)}
                className="self-start rounded-md px-2 py-1 text-[11.5px] text-[var(--fg-subtle)] transition-colors hover:text-[var(--fg)] cursor-pointer outline-none"
              >
                {showAllFiles ? t("collapseFiles") : t("showAllFiles", { n: files.length })}
              </button>
            )}
          </div>

          {diffOpen && rec.diff_stat && (
            <div className="border-t border-[var(--border)]/60 bg-[var(--bg)]/35 px-3.5 py-2.5">
              <DiffView diffStat={rec.diff_stat} />
            </div>
          )}
        </div>
      )}

      {/* Block 3a: Prompt (Collapsed by Default) */}
      <OverviewDisclosureRow
        icon="fileText"
        label="Prompt"
        preview={promptPreview}
        open={promptOpen}
        onToggle={() => {
          const next = !promptOpen;
          setPromptOpen(next);
          if (next) ensureDetail();
        }}
      >
        <PromptContent rec={rec} rawMode={rawPrompt} onRawModeChange={setRawPrompt} />
      </OverviewDisclosureRow>

      {/* Block 3b: Execution Steps (Collapsed by Default) */}
      <OverviewDisclosureRow
        icon={live ? "loader" : "list"}
        iconClass={live ? "animate-spin text-[var(--accent)]" : undefined}
        label={t("stepList")}
        count={steps.length}
        meta={
          plan.length > 0 ? (
            <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--fg-subtle)]">
              {planDone}/{plan.length}
            </span>
          ) : undefined
        }
        preview={stepsPreview}
        open={stepsOpen}
        onToggle={() => {
          const next = !stepsOpen;
          setStepsOpen(next);
          if (next) ensureDetail();
        }}
      >
        <div className="flex flex-col gap-2.5">
          {plan.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {rec.plan_explanation && <MarkdownView source={rec.plan_explanation} cwd={rec.git_root || rec.cwd} />}
              <ol className="m-0 flex list-none flex-col gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5">
                {plan.map((p, idx) => {
                  const state = p.status === "completed" || p.status === "inProgress" ? p.status : "pending";
                  return (
                    <li
                      key={idx}
                      className={cn(
                        "flex items-start gap-2 rounded-md px-2 py-1 text-[12px]",
                        state === "inProgress"
                          ? "bg-[var(--surface-2)] text-[var(--fg)] font-medium"
                          : state === "completed"
                            ? "text-[var(--fg-subtle)]"
                            : "text-[var(--fg-muted)]",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-[2px] inline-flex shrink-0",
                          state === "completed"
                            ? "text-[var(--ok)]"
                            : state === "inProgress"
                              ? "text-[var(--accent)]"
                              : "text-[var(--fg-subtle)]",
                        )}
                      >
                        <Icon
                          name={state === "completed" ? "checkCircle" : state === "inProgress" ? "loader" : "circle"}
                          size={12}
                          className={state === "inProgress" ? "animate-spin" : ""}
                        />
                      </span>
                      <span>{p.step}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {steps.length > 0 ? (
            <div className="w-full min-w-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <ScrollBox className="max-h-[300px] w-full">
                <div className="w-full min-w-0">
                  {steps.map((step, i) => (
                    <StepRow key={step.id || `${step.ts}-${i}`} step={step} cwd={cwd} onExpand={ensureDetail} />
                  ))}
                </div>
              </ScrollBox>
            </div>
          ) : (
            <p className="m-0 text-[12px] text-[var(--fg-subtle)]">
              {live ? t("waitingFirstStep") : t("noSteps")}
            </p>
          )}
        </div>
      </OverviewDisclosureRow>

      {/* Optional standalone Diff row when diff_stat exists without changed_files */}
      {files.length === 0 && rec.diff_stat && (
        <OverviewDisclosureRow
          icon="fileDiff"
          label={t("tabDiff")}
          open={diffOpen}
          onToggle={() => setDiffOpen((v) => !v)}
        >
          <DiffView diffStat={rec.diff_stat} />
        </OverviewDisclosureRow>
      )}

      {/* Block 4: Result Summary */}
      {summaryText && (
        <div className="w-full min-w-0">
          <button
            type="button"
            aria-expanded={summaryOpen}
            onClick={() => {
              const next = !summaryOpen;
              setSummaryOpen(next);
              if (next) ensureDetail();
            }}
            className="flex w-full min-w-0 items-center gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-2)]/65 cursor-pointer outline-none"
          >
            <Icon name="message" size={13} className="shrink-0 text-[var(--fg-subtle)]" />
            <span className="flex-1 text-[12.5px] font-medium text-[var(--fg)]">{t("tabSummary")}</span>
            <Icon
              name="chevronRight"
              size={13}
              className={cn(
                "shrink-0 text-[var(--fg-subtle)] transition-transform duration-150",
                summaryOpen && "rotate-90 text-[var(--fg-muted)]",
              )}
            />
          </button>
          {summaryOpen && (
            <div className="px-3.5 pb-3 pt-0.5">
              <MarkdownView source={summaryText} cwd={cwd} />
            </div>
          )}
        </div>
      )}

      {/* Block 5: Fused Token Footer */}
      {hasTokens && (
        <div className="flex flex-col gap-1.5 bg-[var(--surface-2)]/25 px-3.5 py-2.5">
          <TokenVial
            usage={{ input_tokens: inputTok, cached_input_tokens: cachedTok, output_tokens: outputTok }}
            thin
          />
          <div
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]"
            title={`${t("tokensTotal")} ${totalTok.toLocaleString()} · ${t("tokensInput")} ${inputTok.toLocaleString()} · ${t("tokensCached")} ${cachedTok.toLocaleString()} · ${t("tokensOutput")} ${outputTok.toLocaleString()}${reasoningTok > 0 ? ` · ${t("tokensReasoning")} ${reasoningTok.toLocaleString()}` : ""}`}
          >
            <span>
              {t("tokensTotal")}{" "}
              <strong className="font-medium text-[var(--fg)]">{formatTokens(totalTok)}</strong>
            </span>
            <span className="truncate">
              {t("tokensInput")} {formatTokens(inputTok)} · {t("tokensCached")} {formatTokens(cachedTok)} ·{" "}
              {t("tokensOutput")} {formatTokens(outputTok)}
              {reasoningTok > 0 ? ` · ${t("tokensReasoning")} ${formatTokens(reasoningTok)}` : ""}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
