import { App } from "@modelcontextprotocol/ext-apps";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  applyThemeFromContext,
  callTool,
  extractStructuredPayload,
  initFallbackTheme,
  registerUiApp,
} from "./api";
import { useCallDetailCache } from "./components/CallDetails";
import {
  ActionButton,
  Button,
  ConfirmModal,
  ErrorBanner,
  SegmentedControl,
  Tip,
  ToastHost,
  TooltipProvider,
  initDocumentLang,
  pushToast,
  type ConfirmState,
} from "./components/Primitives";
import { t, useLang } from "./i18n";
import { BrandMark, Icon } from "./icons";
import { cn } from "./lib/utils";
import type {
  HandoffsPayload,
  HealthPayload,
  ModelListPayload,
  PolicyPayload,
  ProvidersPayload,
  QuotaPayload,
  SettingsPayload,
  SettingValue,
  TelemetrySnapshot,
  ThreadListPayload,
} from "./types";
import { ActivityTab } from "./views/ActivityTab";
import { OverviewTab, type OverviewDrillParams } from "./views/OverviewTab";
import { PolicyTab, type PolicyCategory } from "./views/PolicyTab";
import { ProvidersTab } from "./views/ProvidersTab";
import { SystemTab } from "./views/SystemTab";

type MainTab = "overview" | "activity" | "policy" | "providers" | "system";

const app = new App({ name: "AGY × Codex Manager", version: "5.0.0" }, {});
registerUiApp(app);
initFallbackTheme();
initDocumentLang();

let connectStarted = false;

function ManagerApp() {
  useLang();
  const [tab, setTab] = useState<MainTab>("overview");
  const [visitedTabs, setVisitedTabs] = useState<Set<MainTab>>(() => new Set(["overview"]));
  const [scrolled, setScrolled] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [connectError, setConnectError] = useState("");
  const [telemetryError, setTelemetryError] = useState("");

  const [snapshot, setSnapshot] = useState<TelemetrySnapshot | null>(null);
  const [observedAt, setObservedAt] = useState(() => performance.now());
  const [quota, setQuota] = useState<QuotaPayload | null>(null);
  const [policy, setPolicy] = useState<PolicyPayload | null>(null);
  const [policyError, setPolicyError] = useState("");
  const [handoffs, setHandoffs] = useState<HandoffsPayload | null>(null);
  const [handoffError, setHandoffError] = useState("");
  const [providersData, setProvidersData] = useState<ProvidersPayload | null>(null);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [modelsData, setModelsData] = useState<ModelListPayload | null>(null);
  const [threadsData, setThreadsData] = useState<ThreadListPayload | null>(null);

  const [pendingSettings, setPendingSettings] = useState<Map<string, SettingValue>>(() => new Map());
  const [errorShakeKeys, setErrorShakeKeys] = useState<Set<string>>(() => new Set());
  const [cancellingJobs, setCancellingJobs] = useState<Set<string>>(() => new Set());
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [policyCategoryHint, setPolicyCategoryHint] = useState<PolicyCategory | null>(null);
  const [drillRequest, setDrillRequest] = useState<OverviewDrillParams | null>(null);

  const detailCache = useCallDetailCache(app);

  const tabRef = useRef<MainTab>(tab);
  tabRef.current = tab;
  const autoRef = useRef(autoRefresh);
  autoRef.current = autoRefresh;
  const connectedRef = useRef(false);
  const systemLoadedRef = useRef(false);
  const telemetryReqRef = useRef(0);
  const policyReqRef = useRef(0);
  const policyGenRef = useRef(0);
  const quotaReqRef = useRef(0);
  const providersReqRef = useRef(0);
  const healthReqRef = useRef(0);
  const modelsReqRef = useRef(0);
  const threadsReqRef = useRef(0);
  const handoffsReqRef = useRef(0);
  const pendingCountRef = useRef(0);
  const pendingKeysRef = useRef<Set<string>>(new Set());
  const prevActiveIdsRef = useRef<Set<string>>(new Set());
  const saveChainRef = useRef(Promise.resolve());
  const pollBusyRef = useRef(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const syncTransitionedDetails = useCallback(
    async (data: TelemetrySnapshot) => {
      const nextActive = new Set(data.active_calls.map((c) => c.call_id));
      const toSync: TelemetrySnapshot["active_calls"] = [...data.active_calls];
      for (const h of data.history) {
        if (prevActiveIdsRef.current.has(h.call_id) || detailCache.hasCached(h.call_id)) {
          toSync.push(h);
        }
      }
      prevActiveIdsRef.current = nextActive;
      if (toSync.length) {
        await Promise.all(toSync.map((c) => detailCache.syncLive(c)));
      }
    },
    [detailCache],
  );

  const fetchTelemetry = useCallback(async (): Promise<boolean> => {
    const req = ++telemetryReqRef.current;
    try {
      const data = await callTool<TelemetrySnapshot>(app, "codex_get_telemetry", { limit: 150 });
      if (req !== telemetryReqRef.current) return true;
      setTelemetryError("");
      setSnapshot(data);
      setObservedAt(performance.now());
      await syncTransitionedDetails(data);
      return true;
    } catch (err) {
      if (req === telemetryReqRef.current) setTelemetryError(String(err));
      return false;
    }
  }, [syncTransitionedDetails]);

  const fetchPolicy = useCallback(async (forceAfterSave = false) => {
    if (pendingCountRef.current > 0 && !forceAfterSave) return null;
    const gen = policyGenRef.current;
    const req = ++policyReqRef.current;
    try {
      const data = await callTool<PolicyPayload>(app, "codex_get_workflow_policy");
      if (gen !== policyGenRef.current || req !== policyReqRef.current) return null;
      setPolicy(data);
      setPolicyError("");
      return data;
    } catch (err) {
      if (req === policyReqRef.current) setPolicyError(String(err));
      return null;
    }
  }, []);

  const fetchQuota = useCallback(async (force = false): Promise<boolean> => {
    const req = ++quotaReqRef.current;
    try {
      const data = await callTool<QuotaPayload>(app, "codex_app_quota", { force });
      if (req === quotaReqRef.current) setQuota(data);
      return true;
    } catch {
      return false;
    }
  }, []);

  const fetchProviders = useCallback(async (): Promise<boolean> => {
    const req = ++providersReqRef.current;
    try {
      const data = await callTool<ProvidersPayload>(app, "codex_app_providers", { action: "list" });
      if (req === providersReqRef.current) setProvidersData(data);
      return true;
    } catch {
      return false;
    }
  }, []);

  const fetchHealth = useCallback(async (): Promise<boolean> => {
    const req = ++healthReqRef.current;
    try {
      const data = await callTool<HealthPayload>(app, "codex_app_health");
      if (req === healthReqRef.current) setHealth(data);
      return true;
    } catch {
      return false;
    }
  }, []);

  const fetchModelsAndThreads = useCallback(async (): Promise<boolean> => {
    systemLoadedRef.current = true;
    const mReq = ++modelsReqRef.current;
    const tReq = ++threadsReqRef.current;
    const [mOk, tOk] = await Promise.all([
      callTool<ModelListPayload>(app, "codex_app_models")
        .then((d) => {
          if (mReq === modelsReqRef.current) setModelsData(d);
          return true;
        })
        .catch(() => false),
      callTool<ThreadListPayload>(app, "codex_app_threads", { action: "list" })
        .then((d) => {
          if (tReq === threadsReqRef.current) setThreadsData(d);
          return true;
        })
        .catch(() => false),
    ]);
    return mOk && tOk;
  }, []);

  const fetchSystemAll = useCallback(async (): Promise<boolean> => {
    const [hOk, mtOk] = await Promise.all([fetchHealth(), fetchModelsAndThreads()]);
    return hOk && mtOk;
  }, [fetchHealth, fetchModelsAndThreads]);

  const fetchHandoffs = useCallback(async (): Promise<boolean> => {
    const req = ++handoffsReqRef.current;
    try {
      const data = await callTool<HandoffsPayload>(app, "codex_app_handoffs");
      if (req === handoffsReqRef.current) {
        setHandoffs(data);
        setHandoffError("");
      }
      return true;
    } catch (err) {
      if (req === handoffsReqRef.current) setHandoffError(String(err));
      return false;
    }
  }, []);

  const handleUpdateSetting = useCallback(
    async (key: string, value: SettingValue) => {
      if (pendingKeysRef.current.has(key)) return;
      pendingKeysRef.current.add(key);
      policyGenRef.current += 1;
      pendingCountRef.current += 1;
      setPendingSettings((prev) => new Map(prev).set(key, value));

      saveChainRef.current = saveChainRef.current.then(async () => {
        try {
          const updated = await callTool<SettingsPayload>(app, "codex_app_settings", {
            action: "update",
            values: { [key]: value },
          });
          policyGenRef.current += 1;
          setPolicy((prev) => (prev ? { ...prev, values: updated.values, definitions: updated.definitions } : prev));
          pushToast(t("settingsSavedToast"), "ok");
          if (key === "show_deepseek_balance" && value === true) {
            await fetchQuota(true);
          }
          await fetchPolicy(true);
        } catch (err) {
          pushToast(String(err), "err");
          setErrorShakeKeys((prev) => new Set(prev).add(key));
          window.setTimeout(() => {
            setErrorShakeKeys((prev) => {
              const next = new Set(prev);
              next.delete(key);
              return next;
            });
          }, 360);
        } finally {
          policyGenRef.current += 1;
          pendingCountRef.current = Math.max(0, pendingCountRef.current - 1);
          pendingKeysRef.current.delete(key);
          setPendingSettings((prev) => {
            const next = new Map(prev);
            next.delete(key);
            return next;
          });
        }
      });
      await saveChainRef.current;
    },
    [fetchPolicy, fetchQuota],
  );

  const handleResetSettings = useCallback(async () => {
    policyGenRef.current += 1;
    pendingCountRef.current += 1;
    saveChainRef.current = saveChainRef.current.then(async () => {
      try {
        const reset = await callTool<SettingsPayload>(app, "codex_app_settings", { action: "reset" });
        policyGenRef.current += 1;
        setPolicy((prev) => (prev ? { ...prev, values: reset.values, definitions: reset.definitions } : prev));
        pushToast(t("resetDefaultsToast"), "ok");
        await fetchPolicy(true);
      } catch (err) {
        pushToast(String(err), "err");
      } finally {
        policyGenRef.current += 1;
        pendingCountRef.current = Math.max(0, pendingCountRef.current - 1);
      }
    });
    await saveChainRef.current;
  }, [fetchPolicy]);

  const handleCancelJob = useCallback(
    async (jobId: string) => {
      setCancellingJobs((prev) => new Set(prev).add(jobId));
      try {
        const res = await callTool<{ status?: string; error?: string; cancelled?: boolean }>(
          app,
          "codex_cancel_task",
          { job_id: jobId },
        );
        if (res?.error) {
          pushToast(res.error, "err");
        } else if (res?.status === "completed" || res?.status === "failed") {
          pushToast(t("cancelAlreadyDone"), "info");
        } else {
          pushToast(t("cancelledToast"), "info");
        }
        await fetchTelemetry();
      } catch (err) {
        pushToast(String(err), "err");
      } finally {
        setCancellingJobs((prev) => {
          const next = new Set(prev);
          next.delete(jobId);
          return next;
        });
      }
    },
    [fetchTelemetry],
  );

  const beginProviderMutation = useCallback(() => {
    providersReqRef.current += 1;
    return providersReqRef.current;
  }, []);

  const handleProvidersChanged = useCallback((next: ProvidersPayload, mutationSeq?: number) => {
    if (mutationSeq !== undefined) {
      if (mutationSeq !== providersReqRef.current) return;
    } else {
      providersReqRef.current += 1;
    }
    setProvidersData(next);
  }, []);

  const closeConfirm = useCallback(() => setConfirmState(null), []);

  const handleClearHistory = useCallback(async () => {
    const res = await callTool<{ cleared?: boolean; error?: string }>(app, "codex_clear_telemetry");
    if (res?.cleared !== true) {
      throw new Error(res?.error || t("requestFailed"));
    }
    detailCache.clear();
    setSnapshot((prev) => (prev ? { ...prev, history: [] } : prev));
    pushToast(t("clearedToast"), "ok");
    const ok = await fetchTelemetry();
    if (!ok) pushToast(t("refreshFailed"), "err");
  }, [detailCache, fetchTelemetry]);

  const handleManualRefresh = useCallback(async (): Promise<boolean> => {
    const [telOk, quotaAndPolicyOk, provOk, handoffsOk, sysOk] = await Promise.all([
      fetchTelemetry(),
      fetchQuota(true).then(async (qOk) => {
        const pol = await fetchPolicy();
        return qOk && (pol !== null || pendingCountRef.current > 0);
      }),
      fetchProviders(),
      tabRef.current === "activity" ? fetchHandoffs() : Promise.resolve(true),
      tabRef.current === "system" || systemLoadedRef.current ? fetchSystemAll() : Promise.resolve(true),
    ]);
    const ok = Boolean(telOk && quotaAndPolicyOk && provOk && handoffsOk && sysOk);
    if (!ok) pushToast(t("refreshFailed"), "err");
    return ok;
  }, [fetchTelemetry, fetchQuota, fetchPolicy, fetchProviders, fetchHandoffs, fetchSystemAll]);

  const connectHost = useCallback(async () => {
    if (connectStarted) return;
    connectStarted = true;
    setConnectError("");
    try {
      await app.connect();
      connectedRef.current = true;
      applyThemeFromContext(app.getHostContext());
      void fetchTelemetry();
      void fetchProviders();
      void fetchHealth();
      const pol = await fetchPolicy();
      const freshOnOpen = typeof pol?.values?.fresh_quota_on_open === "boolean" ? pol.values.fresh_quota_on_open : true;
      await fetchQuota(freshOnOpen);
      await fetchPolicy();
    } catch (err) {
      connectStarted = false;
      connectedRef.current = false;
      setConnectError(err ? `${t("connectFailed")}: ${String(err)}` : t("connectFailed"));
    }
  }, [fetchTelemetry, fetchProviders, fetchHealth, fetchPolicy, fetchQuota]);

  useEffect(() => {
    app.ontoolinput = () => {};
    app.ontoolresult = (result) => {
      const data = extractStructuredPayload<TelemetrySnapshot>(result);
      if (data?.stats && Array.isArray(data.active_calls) && Array.isArray(data.history)) {
        telemetryReqRef.current += 1;
        setSnapshot(data);
        setObservedAt(performance.now());
        void syncTransitionedDetails(data);
      }
    };
    app.ontoolcancelled = ({ reason }) => setTelemetryError(reason || t("cancelled"));
    app.onhostcontextchanged = applyThemeFromContext;

    void connectHost();
  }, [connectHost, syncTransitionedDetails]);

  useEffect(() => {
    const tick = async () => {
      if (!connectedRef.current || document.hidden || !autoRef.current || pollBusyRef.current) return;
      pollBusyRef.current = true;
      try {
        await Promise.all([
          fetchTelemetry(),
          tabRef.current === "overview" || tabRef.current === "policy" ? fetchPolicy() : Promise.resolve(),
        ]);
      } finally {
        pollBusyRef.current = false;
      }
    };
    const id = window.setInterval(() => void tick(), 3200);
    const onVis = () => {
      if (!document.hidden) void tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [fetchTelemetry, fetchPolicy]);

  const handleTabChange = (next: MainTab) => {
    setTab(next);
    setVisitedTabs((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
    if (next === "system") {
      void fetchSystemAll();
    } else if ((next === "policy" || next === "providers") && !systemLoadedRef.current) {
      void fetchSystemAll();
    }
    if (next === "policy") void fetchPolicy();
    if (next === "activity") void fetchHandoffs();
  };

  const activeCount = snapshot?.active_calls.length || 0;
  const enabledProvidersCount = 1 + (providersData?.providers || []).filter((p) => p.enabled).length;

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        {/* Powertools-Style Single-Row Minimalist Header */}
        <header
          className={cn(
            "sticky top-0 z-30 border-b bg-[var(--bg)]/90 backdrop-blur-md transition-colors duration-150",
            scrolled ? "border-[var(--border)]" : "border-transparent",
          )}
        >
          <div className="mx-auto flex w-full max-w-[1040px] flex-wrap items-center justify-between gap-3 px-6 py-3.5">
            <div className="flex items-center gap-2.5">
              <BrandMark size={28} />
              <h1 className="m-0 text-[18px] font-semibold tracking-tight text-[var(--fg)]">
                {t("monitorTitle")}
              </h1>
              {activeCount > 0 && (
                <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-2 text-[11px] font-medium text-[var(--accent)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)] animate-pulse-ring" />
                  {t("statusRunning", { n: activeCount })}
                </span>
              )}
            </div>

            <div className="flex max-w-full items-center gap-2">
              <SegmentedControl
                role="tablist"
                ariaLabel={t("monitorTitle")}
                value={tab}
                onChange={handleTabChange}
                options={[
                  { value: "overview", label: t("navOverview"), badge: activeCount || undefined },
                  { value: "activity", label: t("navActivity") },
                  { value: "policy", label: t("navPolicy") },
                  { value: "providers", label: t("navProviders"), badge: enabledProvidersCount },
                  { value: "system", label: t("navSystem") },
                ]}
              />

              <Tip content={autoRefresh ? t("autoSyncOnTip") : t("autoSyncOffTip")}>
                <button
                  type="button"
                  aria-pressed={autoRefresh}
                  aria-label={autoRefresh ? t("autoOn") : t("autoOff")}
                  onClick={() => setAutoRefresh((v) => !v)}
                  className={cn(
                    "relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40",
                    autoRefresh
                      ? "border-[var(--border)] bg-[var(--surface-2)]/70 text-[var(--fg-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--fg)]"
                      : "border-transparent bg-transparent text-[var(--fg-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-muted)]",
                  )}
                >
                  <Icon name={autoRefresh ? "pause" : "play"} size={13} />
                  <span
                    className={cn(
                      "absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full",
                      autoRefresh ? "bg-[var(--ok)]" : "bg-[var(--fg-subtle)]/45",
                    )}
                  />
                </button>
              </Tip>

              <Tip content={t("refresh")}>
                <ActionButton
                  icon="refresh"
                  title={t("refresh")}
                  variant="pill"
                  size="iconRound"
                  onClick={handleManualRefresh}
                />
              </Tip>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1040px] px-6 pb-10 pt-2">
          {connectError && (
            <ErrorBanner className="mb-4 justify-between">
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

          {telemetryError && (
            <ErrorBanner className="mb-4">
              <Icon name="alertCircle" size={14} />
              <span>{telemetryError}</span>
            </ErrorBanner>
          )}

          {visitedTabs.has("overview") && (
            <div hidden={tab !== "overview"} role="tabpanel">
              <OverviewTab
                app={app}
                snapshot={snapshot}
                observedAt={observedAt}
                quota={quota}
                policy={policy}
                policyError={policyError}
                health={health}
                detailCache={detailCache}
                cancellingJobs={cancellingJobs}
                pendingKeys={pendingSettings}
                onUpdateSetting={handleUpdateSetting}
                onCancelJob={handleCancelJob}
                onRefreshQuota={async () => {
                  const qOk = await fetchQuota(true);
                  const pol = await fetchPolicy();
                  const ok = qOk && (pol !== null || pendingCountRef.current > 0);
                  if (!ok) pushToast(t("refreshFailed"), "err");
                  return ok;
                }}
                onJumpPolicy={(cat) => {
                  if (cat) setPolicyCategoryHint(cat);
                  handleTabChange("policy");
                }}
                onJumpSystem={() => handleTabChange("system")}
                onDrillDown={(params) => {
                  setDrillRequest(params);
                  handleTabChange("activity");
                }}
              />
            </div>
          )}

          {visitedTabs.has("activity") && (
            <div hidden={tab !== "activity"} role="tabpanel">
              <ActivityTab
                app={app}
                snapshot={snapshot}
                observedAt={observedAt}
                handoffs={handoffs}
                handoffError={handoffError}
                detailCache={detailCache}
                cancellingJobs={cancellingJobs}
                drillRequest={drillRequest}
                onDrillConsumed={() => setDrillRequest(null)}
                onCancelJob={handleCancelJob}
                onRefreshHandoffs={fetchHandoffs}
                onClearHistory={handleClearHistory}
                onRequestConfirm={setConfirmState}
              />
            </div>
          )}

          {visitedTabs.has("policy") && (
            <div hidden={tab !== "policy"} role="tabpanel">
              <PolicyTab
                policy={policy}
                policyError={policyError}
                availableModels={modelsData?.models.map((m) => m.id) || []}
                initialCategory={policyCategoryHint}
                onCategoryConsumed={() => setPolicyCategoryHint(null)}
                pendingKeys={pendingSettings}
                errorShakeKeys={errorShakeKeys}
                onUpdateSetting={handleUpdateSetting}
                onResetSettings={handleResetSettings}
                onRequestConfirm={setConfirmState}
              />
            </div>
          )}

          {visitedTabs.has("providers") && (
            <div hidden={tab !== "providers"} role="tabpanel">
              <ProvidersTab
                app={app}
                providersData={providersData}
                modelsData={modelsData}
                defaultModel={snapshot?.defaults.default_model}
                onBeginProviderMutation={beginProviderMutation}
                onProvidersChanged={handleProvidersChanged}
                onRefreshModels={fetchModelsAndThreads}
                onRequestConfirm={setConfirmState}
              />
            </div>
          )}

          {visitedTabs.has("system") && (
            <div hidden={tab !== "system"} role="tabpanel">
              <SystemTab
                app={app}
                health={health}
                modelsData={modelsData}
                threadsData={threadsData}
                onRefreshHealth={async () => {
                  const ok = await fetchHealth();
                  if (!ok) pushToast(t("refreshFailed"), "err");
                  return ok;
                }}
                onRefreshSystem={fetchSystemAll}
                onRequestConfirm={setConfirmState}
              />
            </div>
          )}
        </main>

        <ConfirmModal state={confirmState} onClose={closeConfirm} />
        <ToastHost />
      </div>
    </TooltipProvider>
  );
}

createRoot(document.getElementById("app")!).render(<ManagerApp />);
