import type { App } from "@modelcontextprotocol/ext-apps";
import { useMemo, useState } from "react";
import { callTool, copyText, resolveRecordProject } from "../api";
import {
  ActionButton,
  Button,
  Card,
  EffortBars,
  EmptyState,
  ErrorBanner,
  Pill,
  ProviderBadge,
  SearchInput,
  pushToast,
  type ConfirmState,
} from "../components/Primitives";
import { t } from "../i18n";
import { Icon } from "../icons";
import type { HealthPayload, ModelListPayload, ThreadListPayload } from "../types";

interface SystemTabProps {
  app: App;
  health: HealthPayload | null;
  modelsData: ModelListPayload | null;
  threadsData: ThreadListPayload | null;
  onRefreshHealth: () => Promise<boolean | void>;
  onRefreshSystem: () => Promise<boolean | void>;
  onRequestConfirm: (state: ConfirmState) => void;
}

export function SystemTab({
  app,
  health,
  modelsData,
  threadsData,
  onRefreshHealth,
  onRefreshSystem,
  onRequestConfirm,
}: SystemTabProps) {
  const [modelQuery, setModelQuery] = useState("");

  const threads = threadsData?.threads || [];
  const groupedThreads = useMemo(() => {
    const map = new Map<string, typeof threads>();
    for (const th of threads) {
      const projKey = resolveRecordProject({ project: th.project, cwd: th.cwd }) || "";
      const list = map.get(projKey) || [];
      list.push(th);
      map.set(projKey, list);
    }
    return [...map.entries()];
  }, [threads]);

  const filteredModels = useMemo(() => {
    const all = modelsData?.models || [];
    const q = modelQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter((m) =>
      [m.id, m.display_name, m.description, m.provider, m.provider_name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [modelsData, modelQuery]);

  const bundlesSummary = health?.ui_bundles
    ? Object.entries(health.ui_bundles)
        .map(([k, v]) => `${k}.html (${v.exists ? `${Math.round(v.size_bytes / 1024)}KB` : "missing"})`)
        .join(" · ")
    : "—";

  const kvRows: Array<[string, string, boolean]> = [
    [t("healthProtocol"), health?.protocol || "codex app-server --stdio", true],
    [
      t("healthAuth"),
      !health ? t("healthChecking") : health.auth_mode === "api_key" ? t("healthAuthApiKey") : t("healthAuthChatgpt"),
      false,
    ],
    [t("healthProxy"), t("healthProxyNone"), false],
    [t("healthTelemetry"), t("healthTelemetryLocal"), false],
    [t("healthBinary"), health?.codex_exe || "—", true],
    [t("healthPython"), `Python ${health?.python_version || "—"} · v${health?.server_version || "5.0.0"}`, true],
    [t("healthBundles"), bundlesSummary, true],
  ];

  return (
    <div className="flex flex-col gap-4 animate-enter">
      {/* Protocol & Runtime Health */}
      <Card className="flex flex-col gap-3.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--ok-soft)] text-[var(--ok)]">
              <Icon name="shieldCheck" size={13} />
            </span>
            <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("healthTitle")}</h2>
            <Pill tone={!health ? "neutral" : health.ok ? "ok" : "danger"}>
              {!health ? t("healthChecking") : health.ok ? t("healthVerified") : t("healthDegraded")}
            </Pill>
          </div>
          <ActionButton
            icon="refresh"
            label={t("healthRefresh")}
            busyLabel={t("healthChecking")}
            doneLabel={t("updated")}
            onClick={onRefreshHealth}
          />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {kvRows.map(([k, v, isMono]) => (
            <div
              key={k}
              className="flex flex-col gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)]/60 px-3 py-2"
            >
              <span className="text-[11px] text-[var(--fg-subtle)]">{k}</span>
              <span className={`truncate text-[12px] text-[var(--fg)] ${isMono ? "font-mono" : ""}`} title={v}>
                {v}
              </span>
            </div>
          ))}
        </div>

        {health?.errors && health.errors.length > 0 && (
          <ErrorBanner>
            <Icon name="alertTriangle" size={14} />
            <span>{health.errors.join(" | ")}</span>
          </ErrorBanner>
        )}
      </Card>

      {/* Active App-Server Threads */}
      <Card className="flex flex-col gap-3.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--fg-muted)]">
              <Icon name="server" size={13} />
            </span>
            <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("threadsTitle")}</h2>
            <Pill className="font-mono tabular-nums">{threads.length}</Pill>
          </div>
          <Button
            variant="danger"
            size="xs"
            onClick={() =>
              onRequestConfirm({
                title: t("resetConfirmTitle"),
                desc: t("resetConfirmDesc"),
                confirmLabel: t("resetAction"),
                danger: true,
                onConfirm: async () => {
                  await callTool(app, "codex_app_threads", { action: "reset" });
                  pushToast(t("resetToast"), "ok");
                  await onRefreshSystem();
                },
              })
            }
          >
            <Icon name="reset" size={12} />
            <span>{t("resetServer")}</span>
          </Button>
        </div>

        {!threads.length ? (
          <EmptyState icon="terminal" compact>
            {t("noThreads")}
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-3">
            {groupedThreads.map(([projKey, list]) => {
              const projName = projKey || t("projectGeneral");
              const hasRealProject = Boolean(projKey);
              return (
                <div
                  key={projKey || "__general__"}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon name="folderGit" size={13} className="text-[var(--fg-subtle)]" />
                      <strong className="text-[12.5px] font-medium text-[var(--fg)]">{projName}</strong>
                      <Pill className="font-mono tabular-nums">{list.length}</Pill>
                    </div>
                    {hasRealProject && (
                      <ActionButton
                        icon="xCircle"
                        label={t("closeProjectThreads")}
                        variant="danger"
                        size="xs"
                        onClick={async () => {
                          const res = await callTool<{ closed_count?: number }>(app, "codex_app_threads", {
                            action: "close_project",
                            project: projKey,
                          });
                          pushToast(
                            t("closedProjectThreadsToast", { project: projName, n: res.closed_count ?? list.length }),
                            "ok",
                          );
                          await onRefreshSystem();
                        }}
                      />
                    )}
                  </div>

                  {list.map((th) => (
                    <div
                      key={th.thread_id}
                      className="flex flex-col gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[12px] font-medium text-[var(--fg)]">{th.thread_id}</span>
                          {th.ephemeral && <Pill>{t("ephemeralBadge")}</Pill>}
                          {th.session_key && <Pill tone="accent" className="font-mono">#{th.session_key}</Pill>}
                          <ProviderBadge provider={th.provider} providerKind={th.provider_kind} />
                          {th.model && <Pill className="font-mono">{th.model}</Pill>}
                          {th.reasoning_effort && <EffortBars effort={th.reasoning_effort} />}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] tabular-nums text-[var(--fg-subtle)]">
                            {t("turnsCount", { n: th.turn_count })}
                          </span>
                          <ActionButton
                            icon="copy"
                            label={t("copyThread")}
                            doneLabel={t("copiedShort")}
                            variant="ghost"
                            size="xs"
                            onClick={async () => {
                              const ok = await copyText(th.thread_id);
                              if (ok) pushToast(t("copied", { label: "Thread ID" }), "ok");
                              else pushToast(t("clipboardUnavailable", { label: "Thread ID", value: th.thread_id }), "err");
                              return ok;
                            }}
                          />
                          <ActionButton
                            icon="x"
                            label={t("closeThread")}
                            variant="danger"
                            size="xs"
                            onClick={async () => {
                              const res = await callTool<{ closed?: boolean; error?: string }>(app, "codex_app_threads", {
                                action: "close",
                                thread_id: th.thread_id,
                              });
                              if (res?.closed === false) {
                                pushToast(res.error || t("closeThreadFailed"), "err");
                                await onRefreshSystem();
                                return false;
                              }
                              pushToast(t("closedThreadToast"), "ok");
                              await onRefreshSystem();
                              return true;
                            }}
                          />
                        </div>
                      </div>
                      {th.cwd && <span className="truncate font-mono text-[11px] text-[var(--fg-subtle)]">{th.cwd}</span>}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Available Models Catalog */}
      <Card className="flex flex-col gap-3.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--fg-muted)]">
              <Icon name="cpu" size={13} />
            </span>
            <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("localModelsTitle")}</h2>
            {modelsData && <Pill className="font-mono tabular-nums">{modelsData.models.length}</Pill>}
          </div>
          <SearchInput
            value={modelQuery}
            onChange={setModelQuery}
            placeholder={t("searchModelsPlaceholder")}
            compact
            className="w-[min(240px,100%)]"
          />
        </div>

        {!modelsData ? (
          <p className="m-0 text-[12.5px] text-[var(--fg-muted)]">{t("loadingModels")}</p>
        ) : !filteredModels.length ? (
          <p className="m-0 text-[12.5px] text-[var(--fg-muted)]">{t("noModels")}</p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredModels.map((m) => (
              <article
                key={m.id}
                className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="truncate font-mono text-[12px] font-medium text-[var(--fg)]" title={m.id}>
                    {m.id}
                  </strong>
                  <div className="flex shrink-0 items-center gap-1">
                    <ProviderBadge provider={m.provider} providerKind={m.provider_kind} />
                    {Boolean(m.is_configured_default) && <Pill tone="ok">{t("configuredDefault")}</Pill>}
                    {Boolean(m.is_cli_default) && <Pill>{t("cliDefault")}</Pill>}
                  </div>
                </div>
                {m.description && <p className="m-0 text-[11.5px] leading-relaxed text-[var(--fg-muted)]">{m.description}</p>}
                {m.supported_reasoning_efforts.length > 0 && (
                  <div className="mt-auto flex flex-wrap items-center gap-1">
                    {m.supported_reasoning_efforts.map((eff) => (
                      <EffortBars key={eff} effort={eff} />
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
