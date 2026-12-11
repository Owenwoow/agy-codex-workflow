import { App } from "@modelcontextprotocol/ext-apps";
import * as Collapsible from "@radix-ui/react-collapsible";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  applyThemeFromContext,
  callTitle,
  callTool,
  extractStructuredPayload,
  initFallbackTheme,
  isLive,
  registerUiApp,
} from "./api";
import { AuthAuditBadge, CallDetailsView, useCallDetailCache } from "./components/CallDetails";
import {
  Button,
  EffortBars,
  ErrorBanner,
  LiveClock,
  Pill,
  StatusPill,
  ToastHost,
  TooltipProvider,
  initDocumentLang,
  pushToast,
} from "./components/Primitives";
import { t, useLang } from "./i18n";
import { Icon } from "./icons";
import { formatStepLabel } from "./lib/markdown";
import { cn } from "./lib/utils";
import type { CallView, CodexCallPayload, TelemetryRecord, TelemetrySnapshot } from "./types";

const app = new App({ name: "Codex Dispatch", version: "5.0.0" }, {});
registerUiApp(app);
initFallbackTheme();
initDocumentLang();

function matchByAuthoritativeId(input: CallView, activeCalls: TelemetryRecord[]): TelemetryRecord | undefined {
  if (!activeCalls.length || !input.job_id) return undefined;
  return activeCalls.find((r) => r.job_id === input.job_id);
}

let connectStarted = false;

function InlineCardApp() {
  useLang();
  const [rec, setRec] = useState<CallView>({ status: "idle" });
  const [verifiedIdentity, setVerifiedIdentity] = useState(false);
  const [open, setOpen] = useState(false);
  const [minimal, setMinimal] = useState(false);
  const [observedAt, setObservedAt] = useState(() => performance.now());
  const [clockGen, setClockGen] = useState(0);
  const [connectError, setConnectError] = useState("");
  const [pollError, setPollError] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const detailCache = useCallDetailCache(app);

  const inputRef = useRef<CallView>({});
  const recRef = useRef<CallView>(rec);
  recRef.current = rec;
  const verifiedRef = useRef(verifiedIdentity);
  verifiedRef.current = verifiedIdentity;
  const openRef = useRef(open);
  openRef.current = open;
  const connectedRef = useRef(false);
  const genRef = useRef(0);
  const busyGenRef = useRef(-1);
  const timerRef = useRef(0);
  const startedRef = useRef(0);

  const schedule = useCallback((delay: number, fn: () => void) => {
    window.clearTimeout(timerRef.current);
    if (connectedRef.current && !document.hidden && verifiedRef.current && isLive(recRef.current.status)) {
      timerRef.current = window.setTimeout(fn, delay);
    }
  }, []);

  const poll = useCallback(async () => {
    const gen = genRef.current;
    if (busyGenRef.current === gen || !verifiedRef.current || !isLive(recRef.current.status) || document.hidden) return;
    busyGenRef.current = gen;
    try {
      const data = await callTool<TelemetrySnapshot>(app, "codex_get_telemetry", { limit: 60 });
      if (gen !== genRef.current) return;
      const cur = recRef.current;
      const id = cur.call_id;
      let found: CallView | undefined = id
        ? [...data.active_calls, ...data.history].find((r) => r.call_id === id)
        : matchByAuthoritativeId(inputRef.current, data.active_calls);

      if (id && !found) {
        try {
          found = await callTool<CallView>(app, "codex_app_call_detail", { call_id: id });
        } catch (err) {
          if (!cur.job_id || gen !== genRef.current) throw err;
          const job = await callTool<CodexCallPayload>(app, "codex_task_status", { job_id: cur.job_id });
          const merged = { ...job, ...job.result };
          if (merged.call_id && merged.call_id !== id) throw err;
          found = { ...merged, call_id: id, summary: merged.text || merged.summary_preview };
        }
      }
      if (gen !== genRef.current) return;
      if (found) {
        const nextRec: CallView = {
          ...cur,
          ...found,
          prompt: inputRef.current.prompt || found.prompt,
        };
        recRef.current = nextRec;
        setRec(nextRec);
        setObservedAt(performance.now());
        if (nextRec.call_id && (openRef.current || detailCache.hasCached(nextRec.call_id))) {
          await detailCache.load(nextRec, true);
        }
      }
      if (gen === genRef.current) setPollError("");
    } catch (err) {
      if (gen === genRef.current) setPollError(String(err));
    } finally {
      if (gen === genRef.current) {
        busyGenRef.current = -1;
        schedule(1100, () => void poll());
      }
    }
  }, [detailCache, schedule]);

  const connectHost = useCallback(async () => {
    if (connectStarted) return;
    connectStarted = true;
    setConnectError("");
    try {
      await app.connect();
      connectedRef.current = true;
      applyThemeFromContext(app.getHostContext());
      schedule(0, () => void poll());
    } catch (err) {
      connectStarted = false;
      connectedRef.current = false;
      setConnectError(err ? `${t("connectFailed")}: ${String(err)}` : t("connectFailed"));
    }
  }, [poll, schedule]);

  useEffect(() => {
    app.ontoolinput = ({ arguments: args }) => {
      genRef.current += 1;
      const rawArgs = (args || {}) as Record<string, unknown>;
      const { call_id: _dropCid, job_id: _dropJid, ...safeArgs } = rawArgs;
      const nextInput = safeArgs as CallView;
      inputRef.current = nextInput;
      startedRef.current = performance.now();
      setObservedAt(startedRef.current);
      setClockGen((n) => n + 1);
      verifiedRef.current = false;
      setVerifiedIdentity(false);
      const nextRec: CallView = { ...nextInput, status: "running", elapsed_ms: 0 };
      recRef.current = nextRec;
      setRec(nextRec);
      setOpen(false);
      setPollError("");
      setCancelling(false);
      detailCache.clear();
    };

    app.ontoolresult = (result) => {
      genRef.current += 1;
      const payload = extractStructuredPayload<CodexCallPayload>(result);
      const data = { ...payload, ...payload?.result };
      const prev = recRef.current;
      const id = payload?.call_id || data.call_id || prev.call_id;
      const hasAuthId = Boolean(id || data.job_id);
      verifiedRef.current = hasAuthId;
      setVerifiedIdentity(hasAuthId);
      const base = id && prev.call_id && id !== prev.call_id ? inputRef.current : prev;
      if (!isLive(data.status)) {
        setPollError("");
        setCancelling(false);
      }
      const text = result.content?.find((b) => b.type === "text")?.text;
      const isCancelledErr =
        data.status === "cancelled" ||
        (Boolean(result.isError) && /\bcancel(?:led|ed)?\b/i.test(data.error || text || ""));
      const status = isCancelledErr ? "cancelled" : result.isError ? "failed" : data.status || "completed";
      const elapsedFallback = startedRef.current ? performance.now() - startedRef.current : 0;
      const nextRec: CallView = {
        ...base,
        ...data,
        call_id: id,
        status,
        elapsed_ms: data.elapsed_ms ?? elapsedFallback,
        prompt: inputRef.current.prompt || data.prompt,
        error: data.error || (result.isError ? text : undefined),
        summary: data.text || data.summary_preview || (!isLive(status) && !result.isError ? text : undefined),
      };
      const isMin = (payload?.show_inline_card ?? data.show_inline_card) === false;
      setMinimal(isMin);
      if (isMin) setOpen(false);
      recRef.current = nextRec;
      setRec(nextRec);
      setObservedAt(performance.now());
      if (!isMin && hasAuthId && openRef.current && id) {
        void detailCache.load(nextRec, true);
      }
      if (hasAuthId) schedule(0, () => void poll());
    };

    app.ontoolcancelled = ({ reason }) => {
      genRef.current += 1;
      window.clearTimeout(timerRef.current);
      const dur = startedRef.current ? performance.now() - startedRef.current : recRef.current.elapsed_ms;
      const cancelledRec: CallView = { ...recRef.current, duration_ms: dur, status: "cancelled", error: reason };
      recRef.current = cancelledRec;
      setRec(cancelledRec);
      setCancelling(false);
    };

    app.onhostcontextchanged = applyThemeFromContext;

    const onVis = () => schedule(0, () => void poll());
    document.addEventListener("visibilitychange", onVis);

    void connectHost();

    return () => {
      window.clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [connectHost, detailCache, poll, schedule]);

  const handleCancel = async (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const jobId = rec.job_id;
    if (!verifiedRef.current || !jobId || cancelling) return;
    const gen = genRef.current;
    setCancelling(true);
    try {
      const res = await callTool<{ status?: string; error?: string }>(app, "codex_cancel_task", { job_id: jobId });
      if (gen !== genRef.current) return;
      if (res?.error) {
        setCancelling(false);
        pushToast(res.error, "err");
      } else if (res?.status === "completed" || res?.status === "failed") {
        setCancelling(false);
        pushToast(t("cancelAlreadyDone"), "info");
      } else {
        pushToast(t("cancelledToast"), "info");
      }
    } catch (err) {
      if (gen === genRef.current) setCancelling(false);
      pushToast(String(err), "err");
    }
  };

  const view = detailCache.getMerged(rec);
  const title = callTitle(view);
  const lastStep = view.steps?.at(-1);
  const rawStage = lastStep?.label || view.progress_note || (isLive(view.status) ? t("waitingFirstStep") : "");
  const stage = formatStepLabel(rawStage, lastStep?.kind);
  const effectiveStatus = cancelling && isLive(view.status) ? "cancelling" : view.status || "idle";
  const accentBorder =
    effectiveStatus === "running" || effectiveStatus === "cancelling"
      ? "border-l-[var(--accent)]"
      : effectiveStatus === "queued"
        ? "border-l-[var(--warn)]"
        : effectiveStatus === "completed"
          ? "border-l-[var(--ok)]"
          : effectiveStatus === "failed"
            ? "border-l-[var(--danger)]"
            : "border-l-[var(--border-strong)]";
  const filesCount = Number(view.changed_files_count ?? view.changed_files?.length ?? 0);

  return (
    <TooltipProvider>
      <div className="p-1">
        {connectError && (
          <ErrorBanner className="mb-1.5 justify-between">
            <div className="flex min-w-0 items-center gap-1.5">
              <Icon name="alertCircle" size={13} />
              <span className="truncate">{connectError}</span>
            </div>
            <Button size="xs" onClick={() => void connectHost()}>
              <Icon name="refresh" size={11} />
              <span>{t("retryConnect")}</span>
            </Button>
          </ErrorBanner>
        )}

        <Collapsible.Root
          open={open && !minimal}
          onOpenChange={(next) => {
            if (minimal) return;
            setOpen(next);
            if (next && verifiedIdentity && rec.call_id) void detailCache.load(rec);
          }}
          className={cn(
            "overflow-hidden rounded-xl border border-[var(--border)] border-l-2 bg-[var(--surface)] transition-colors",
            accentBorder,
            open && !minimal && "border-[var(--border-strong)]",
          )}
        >
          <div className="flex items-center gap-2 pr-2.5">
            <Collapsible.Trigger asChild disabled={minimal}>
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-2)]/60 cursor-pointer outline-none disabled:cursor-default"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <StatusPill status={effectiveStatus} plain />
                    <span className="text-[12.5px] font-semibold text-[var(--fg)]">Codex</span>
                    <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--fg-muted)]" title={title}>
                      {title}
                    </span>
                  </div>
                  {!minimal && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--fg-subtle)]">
                      {view.model && <span className="font-mono text-[var(--fg-muted)]">{view.model}</span>}
                      {view.reasoning_effort && <EffortBars effort={view.reasoning_effort} />}
                      <AuthAuditBadge rec={view} />
                      {filesCount > 0 && <Pill className="font-mono">{filesCount}F</Pill>}
                      {stage && <span className="min-w-0 truncate">{stage}</span>}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <LiveClock
                    status={effectiveStatus}
                    elapsedMs={view.elapsed_ms}
                    durationMs={view.duration_ms}
                    observedAt={observedAt}
                    resetKey={String(clockGen)}
                    className="text-[var(--fg-muted)]"
                  />
                  {!minimal && (
                    <Icon
                      name="chevronRight"
                      size={14}
                      className={cn("text-[var(--fg-subtle)] transition-transform duration-150", open && "rotate-90")}
                    />
                  )}
                </div>
              </button>
            </Collapsible.Trigger>

            {verifiedIdentity && isLive(view.status) && view.job_id && (
              <Button
                variant="danger"
                size="xs"
                disabled={cancelling || view.status === "cancelling"}
                onClick={handleCancel}
              >
                <Icon name="stop" size={10} />
                <span>{cancelling ? t("cancelling") : t("cancel")}</span>
              </Button>
            )}
          </div>

          {!minimal && (
            <Collapsible.Content className="collapsible-content">
              <div className="flex flex-col gap-2.5 border-t border-[var(--border)] px-3.5 py-3">
                {pollError && (
                  <ErrorBanner>
                    <Icon name="alertCircle" size={13} />
                    <span>{pollError}</span>
                  </ErrorBanner>
                )}
                <CallDetailsView app={app} record={rec} cache={detailCache} mode="compact-tabbed" />
              </div>
            </Collapsible.Content>
          )}
        </Collapsible.Root>

        <ToastHost />
      </div>
    </TooltipProvider>
  );
}

createRoot(document.getElementById("app")!).render(<InlineCardApp />);
