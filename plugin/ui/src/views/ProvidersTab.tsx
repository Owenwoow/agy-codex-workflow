import type { App } from "@modelcontextprotocol/ext-apps";
import * as Dialog from "@radix-ui/react-dialog";
import { useRef, useState, type FormEvent } from "react";
import { callTool } from "../api";
import {
  ActionButton,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Pill,
  ScrollBox,
  SegmentedControl,
  SelectDropdown,
  Switch,
  pushToast,
  type ConfirmState,
} from "../components/Primitives";
import { t } from "../i18n";
import { Icon } from "../icons";
import { cn } from "../lib/utils";
import type {
  ModelListPayload,
  ProviderItem,
  ProviderPreset,
  ProvidersPayload,
  ProviderTestPayload,
} from "../types";

interface ProvidersTabProps {
  app: App;
  providersData: ProvidersPayload | null;
  modelsData: ModelListPayload | null;
  defaultModel?: string | null;
  onBeginProviderMutation: () => number;
  onProvidersChanged: (next: ProvidersPayload, mutationSeq?: number) => void;
  onRefreshModels: () => Promise<boolean | void>;
  onRequestConfirm: (state: ConfirmState) => void;
}

const FALLBACK_PRESETS: Record<string, ProviderPreset> = {
  deepseek: {
    id: "deepseek",
    name: "DeepSeek 官方",
    kind: "deepseek",
    base_url: "https://api.deepseek.com",
    models: ["deepseek-reasoner", "deepseek-chat"],
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    kind: "relay",
    base_url: "https://openrouter.ai/api/v1",
    models: ["deepseek/deepseek-r1", "anthropic/claude-sonnet-4"],
  },
  custom: {
    id: "relay",
    name: "自定义中转站",
    kind: "relay",
    base_url: "https://your-relay-domain.com/v1",
    models: ["gpt-5.4", "claude-sonnet-4"],
  },
};

const INPUT_CLS =
  "h-8 w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none transition-colors focus:border-[var(--border-strong)] read-only:opacity-65";

function ProviderFormModal({
  app,
  existing,
  existingIds,
  initialPreset,
  presets,
  onBeginMutation,
  onClose,
  onSwitchToEdit,
  onSaved,
}: {
  app: App;
  existing?: ProviderItem;
  existingIds: string[];
  initialPreset?: string;
  presets: Record<string, ProviderPreset>;
  onBeginMutation: () => number;
  onClose: () => void;
  onSwitchToEdit: (id: string) => void;
  onSaved: (next: ProvidersPayload, name: string, mutationSeq: number) => void;
}) {
  const resolvePreset = (key: string) => presets[key] || FALLBACK_PRESETS[key] || FALLBACK_PRESETS.deepseek;
  const seed = existing ? null : resolvePreset(initialPreset || "deepseek");

  const [id, setId] = useState(existing?.id || seed?.id || "");
  const [name, setName] = useState(existing?.name || seed?.name || "");
  const [kind, setKind] = useState<"deepseek" | "relay">(
    existing?.kind === "deepseek" ? "deepseek" : seed?.kind === "deepseek" ? "deepseek" : "relay",
  );
  const [baseUrl, setBaseUrl] = useState(existing?.base_url || seed?.base_url || "");
  const [keyMode, setKeyMode] = useState<"raw" | "env">(
    existing?.key_mode || (initialPreset === "openrouter" ? "env" : "raw"),
  );
  const [apiKey, setApiKey] = useState(
    existing
      ? existing.key_mode === "env"
        ? existing.api_key_masked
        : ""
      : initialPreset === "openrouter"
        ? "env:OPENROUTER_API_KEY"
        : "",
  );
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>(existing ? [...existing.models] : [...(seed?.models || [])]);
  const [tagDraft, setTagDraft] = useState("");
  const [toolMode, setToolMode] = useState<"auto" | "write_no_cmd" | "read_only" | "disabled">(
    existing?.tool_mode || "auto",
  );
  const [maxRounds, setMaxRounds] = useState<number>(existing?.max_tool_rounds || 24);
  const [headersRaw, setHeadersRaw] = useState(
    existing?.headers && Object.keys(existing.headers).length ? JSON.stringify(existing.headers) : "",
  );
  const [insecureSsl, setInsecureSsl] = useState(Boolean(existing?.insecure_skip_verify));
  const [advOpen, setAdvOpen] = useState(
    Boolean(existing?.insecure_skip_verify || (existing?.headers && Object.keys(existing.headers).length)),
  );

  const [remoteModels, setRemoteModels] = useState<string[]>([]);
  const [remoteQuery, setRemoteQuery] = useState("");
  const [fetchingRemote, setFetchingRemote] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState("");

  const draftGenRef = useRef(0);
  const fetchOpRef = useRef(0);
  const testOpRef = useRef(0);

  const applyPreset = (key: string) => {
    draftGenRef.current += 1;
    fetchOpRef.current += 1;
    testOpRef.current += 1;
    const p = resolvePreset(key);
    if (!existing) setId(p.id);
    setName(p.name);
    setKind(p.kind);
    setBaseUrl(p.base_url);
    setModels([...p.models]);
    setToolMode("auto");
    setMaxRounds(24);
    setRemoteModels([]);
    setRemoteQuery("");
    setInsecureSsl(false);
    setFetchingRemote(false);
    setTesting(false);
    if (key === "openrouter") {
      setKeyMode("env");
      setApiKey("env:OPENROUTER_API_KEY");
      setHeadersRaw('{"HTTP-Referer": "https://github.com/poliucode/antigravity-codex-mcp"}');
    } else {
      setKeyMode("raw");
      setApiKey("");
      setHeadersRaw("");
    }
    setFormErr("");
  };

  const commitTagDraft = (raw: string): string[] => {
    const v = raw.trim();
    if (!v || models.includes(v)) return models;
    const next = [...models, v];
    setModels(next);
    setTagDraft("");
    return next;
  };

  const buildDraft = () => {
    const finalModels = commitTagDraft(tagDraft);
    let parsedHeaders: Record<string, string> | string = {};
    const trimmedHdr = headersRaw.trim();
    if (trimmedHdr) {
      const obj = JSON.parse(trimmedHdr);
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        throw new Error(t("providerBadHeaders"));
      }
      parsedHeaders = obj;
    }
    const rounds = Number.isFinite(maxRounds) ? Math.max(1, Math.min(60, Math.round(maxRounds))) : 24;
    return {
      id: id.trim(),
      name: name.trim(),
      kind,
      base_url: baseUrl.trim(),
      api_key: apiKey.trim(),
      models: finalModels,
      headers: parsedHeaders,
      insecure_skip_verify: insecureSsl,
      tool_mode: toolMode,
      max_tool_rounds: rounds,
    };
  };

  const duplicateId = !existing && Boolean(id.trim()) && existingIds.includes(id.trim().toLowerCase());

  const handleFetchModels = async () => {
    setFormErr("");
    setFetchingRemote(true);
    const draftGen = draftGenRef.current;
    const opId = ++fetchOpRef.current;
    try {
      const draft = buildDraft();
      const payload = await callTool<{ ok?: boolean; models?: string[]; message?: string }>(
        app,
        "codex_app_providers",
        { action: "fetch_models", provider: draft },
      );
      if (opId !== fetchOpRef.current || draftGen !== draftGenRef.current) return;
      if (payload.ok && Array.isArray(payload.models) && payload.models.length) {
        setRemoteModels(payload.models);
        setRemoteQuery("");
        pushToast(t("fetchedModelsCount", { n: payload.models.length }), "ok");
      } else {
        setFormErr(t("fetchModelsFail", { msg: payload.message || "No models returned" }));
      }
    } catch (err) {
      if (opId === fetchOpRef.current && draftGen === draftGenRef.current) {
        setFormErr(t("fetchModelsFail", { msg: String(err) }));
      }
    } finally {
      if (opId === fetchOpRef.current) setFetchingRemote(false);
    }
  };

  const handleTest = async () => {
    setFormErr("");
    setTesting(true);
    const draftGen = draftGenRef.current;
    const opId = ++testOpRef.current;
    try {
      const draft = buildDraft();
      const payload = await callTool<ProviderTestPayload>(app, "codex_app_providers", {
        action: "test",
        provider: draft,
      });
      if (opId !== testOpRef.current || draftGen !== draftGenRef.current) return;
      if (payload.ok) {
        pushToast(t("providerTestOk", { name: draft.name || draft.id, ms: payload.latency_ms || 0 }), "ok");
      } else {
        setFormErr(t("providerTestFail", { msg: payload.message || "Error" }));
      }
    } catch (err) {
      if (opId === testOpRef.current && draftGen === draftGenRef.current) {
        setFormErr(t("providerTestFail", { msg: String(err) }));
      }
    } finally {
      if (opId === testOpRef.current) setTesting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormErr("");
    if (duplicateId) {
      setFormErr(t("providerIdExists", { id: id.trim().toLowerCase() }));
      return;
    }
    let draft;
    try {
      draft = buildDraft();
    } catch (err) {
      setFormErr(String(err));
      return;
    }
    if (!draft.id || !draft.name || !draft.base_url) {
      setFormErr(t("providerNeedFields"));
      return;
    }
    if (!existing && !draft.api_key) {
      setFormErr(t("providerNeedKey"));
      return;
    }
    if (!draft.models.length) {
      setFormErr(t("providerNeedModel"));
      return;
    }
    setSaving(true);
    const seq = onBeginMutation();
    try {
      const next = await callTool<ProvidersPayload>(app, "codex_app_providers", {
        action: "save",
        provider: { ...draft, create_only: !existing },
      });
      onSaved(next, draft.name || draft.id, seq);
    } catch (err) {
      setFormErr(String(err));
    } finally {
      setSaving(false);
    }
  };

  const q = remoteQuery.trim().toLowerCase();
  const filteredRemote = q ? remoteModels.filter((m) => m.toLowerCase().includes(q)) : remoteModels;
  const title = existing
    ? t("modalTitleEdit", { name: existing.name })
    : initialPreset === "deepseek"
      ? t("modalTitleAddDeepseek")
      : t("modalTitleAdd");

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[9100] bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Content className="radix-pop fixed left-1/2 top-1/2 z-[9101] flex max-h-[calc(100vh-36px)] w-[min(580px,calc(100vw-28px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl text-[var(--fg)] outline-none">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
            <Dialog.Title className="m-0 text-[14.5px] font-semibold text-[var(--fg)]">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="iconXs" disabled={saving} aria-label={t("modalClose")}>
                <Icon name="x" size={15} />
              </Button>
            </Dialog.Close>
          </div>

          <ScrollBox className="min-h-0 flex-1">
            <form id="provider-form" className="flex flex-col gap-3.5 p-5" onSubmit={(e) => void handleSubmit(e)}>
              {!existing && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11.5px] text-[var(--fg-subtle)]">{t("modalPresetQuick")}</span>
                  <Button variant="pill" size="pillXs" onClick={() => applyPreset("deepseek")}>
                    {t("presetDeepseekBtn")}
                  </Button>
                  <Button variant="pill" size="pillXs" onClick={() => applyPreset("openrouter")}>
                    {t("presetOpenRouterBtn")}
                  </Button>
                  <Button variant="pill" size="pillXs" onClick={() => applyPreset("custom")}>
                    {t("presetCustomBtn")}
                  </Button>
                </div>
              )}

              {duplicateId && (
                <ErrorBanner className="justify-between">
                  <div className="flex min-w-0 items-center gap-2">
                    <Icon name="alertTriangle" size={14} />
                    <span>{t("providerIdExists", { id: id.trim().toLowerCase() })}</span>
                  </div>
                  <Button size="xs" onClick={() => onSwitchToEdit(id.trim().toLowerCase())}>
                    {t("editExistingProvider")}
                  </Button>
                </ErrorBanner>
              )}

              {formErr && (
                <ErrorBanner>
                  <Icon name="alertCircle" size={14} />
                  <span>{formErr}</span>
                </ErrorBanner>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[12px] font-medium text-[var(--fg-muted)]" htmlFor="pm-id">
                    {t("fieldProviderId")}
                  </label>
                  <input
                    id="pm-id"
                    className={cn(INPUT_CLS, "font-mono")}
                    value={id}
                    readOnly={Boolean(existing)}
                    placeholder="deepseek"
                    maxLength={32}
                    pattern={"[a-z0-9][a-z0-9_\\-]{0,31}"}
                    required
                    onChange={(e) => setId(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[12px] font-medium text-[var(--fg-muted)]" htmlFor="pm-name">
                    {t("fieldDisplayName")}
                  </label>
                  <input
                    id="pm-name"
                    className={INPUT_CLS}
                    value={name}
                    placeholder="DeepSeek 官方"
                    required
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[12px] font-medium text-[var(--fg-muted)]" htmlFor="pm-url">
                  {t("fieldBaseUrl")}
                </label>
                <input
                  id="pm-url"
                  className={cn(INPUT_CLS, "font-mono")}
                  value={baseUrl}
                  placeholder="https://api.deepseek.com"
                  required
                  onChange={(e) => {
                    draftGenRef.current += 1;
                    setBaseUrl(e.target.value);
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--fg-muted)]">{t("fieldKeyMode")}</span>
                  <span className="text-[11.5px] text-[var(--fg-subtle)]">
                    {existing ? t("keyLeaveBlankHint") : t("fieldKeyHint")}
                  </span>
                </div>
                <div className="self-start">
                  <SegmentedControl
                    size="sm"
                    value={keyMode}
                    onChange={(mode) => {
                      setKeyMode(mode);
                      if (mode === "env" && !apiKey.startsWith("env:")) setApiKey("env:DEEPSEEK_API_KEY");
                      if (mode === "raw" && apiKey.startsWith("env:")) setApiKey("");
                    }}
                    options={[
                      { value: "raw", label: t("modeRawKey") },
                      { value: "env", label: t("modeEnvVar") },
                    ]}
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    className={cn(INPUT_CLS, "font-mono")}
                    type={keyMode === "env" || showKey ? "text" : "password"}
                    value={apiKey}
                    placeholder={
                      keyMode === "env"
                        ? "env:DEEPSEEK_API_KEY"
                        : existing?.has_api_key
                          ? t("keyLeaveBlankHint")
                          : "sk-..."
                    }
                    onChange={(e) => {
                      draftGenRef.current += 1;
                      setApiKey(e.target.value);
                    }}
                  />
                  {keyMode === "raw" && (
                    <Button
                      size="icon"
                      title={showKey ? t("hideKey") : t("showKey")}
                      onClick={() => setShowKey((s) => !s)}
                    >
                      <Icon name={showKey ? "eyeOff" : "eye"} size={14} />
                    </Button>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--fg-muted)]">{t("fieldModels")}</span>
                  <Button size="xs" disabled={fetchingRemote} onClick={() => void handleFetchModels()}>
                    <Icon name={fetchingRemote ? "loader" : "refresh"} size={12} className={fetchingRemote ? "animate-spin" : ""} />
                    <span>{fetchingRemote ? t("fetchingModels") : t("fetchModels")}</span>
                  </Button>
                </div>

                <div className="flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5">
                  {models.map((m) => (
                    <span
                      key={m}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-2)] pl-2.5 pr-1.5 py-0.5 font-mono text-[11.5px] text-[var(--fg)]"
                    >
                      <span>{m}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${m}`}
                        onClick={() => setModels((prev) => prev.filter((x) => x !== m))}
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--fg-subtle)] hover:bg-[var(--surface-3)] hover:text-[var(--fg)] cursor-pointer"
                      >
                        <Icon name="x" size={11} />
                      </button>
                    </span>
                  ))}
                  <input
                    className="min-w-[140px] flex-1 bg-transparent px-1.5 py-0.5 font-mono text-[12px] text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none"
                    value={tagDraft}
                    placeholder={t("modelsPlaceholder")}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitTagDraft(tagDraft);
                      }
                    }}
                  />
                </div>

                {remoteModels.length > 0 && (
                  <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        className={cn(INPUT_CLS, "h-7 flex-1 font-mono text-[12px]")}
                        type="search"
                        value={remoteQuery}
                        placeholder={t("searchRemoteModels")}
                        onChange={(e) => setRemoteQuery(e.target.value)}
                      />
                      <span className="font-mono text-[11px] text-[var(--fg-subtle)]">
                        {t("selectedCount", { n: remoteModels.filter((m) => models.includes(m)).length })} / {filteredRemote.length}
                      </span>
                      <Button
                        size="xs"
                        onClick={() =>
                          setModels((prev) => {
                            const s = new Set(prev);
                            filteredRemote.forEach((m) => s.add(m));
                            return [...s];
                          })
                        }
                      >
                        {t("selectAllFiltered")}
                      </Button>
                      <Button variant="ghost" size="xs" onClick={() => setRemoteModels([])}>
                        {t("collapsePicker")}
                      </Button>
                    </div>
                    <ScrollBox className="max-h-36">
                      <div className="flex flex-wrap gap-1.5 pr-1">
                        {filteredRemote.length ? (
                          filteredRemote.map((m) => {
                            const active = models.includes(m);
                            return (
                              <button
                                key={m}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setModels((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]))
                                }
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer",
                                  active
                                    ? "border-[var(--border-strong)] bg-[var(--surface-active)] text-[var(--fg)] font-medium"
                                    : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]",
                                )}
                              >
                                {active && <Icon name="check" size={10} />}
                                <span>{m}</span>
                              </button>
                            );
                          })
                        ) : (
                          <span className="text-[12px] text-[var(--fg-subtle)]">{t("noMatchingRemoteModels")}</span>
                        )}
                      </div>
                    </ScrollBox>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--fg-subtle)]">{t("quickAddModels")}</span>
                  {["deepseek-reasoner", "deepseek-chat"].map((qm) => (
                    <Button
                      key={qm}
                      variant="pill"
                      size="pillXs"
                      className="font-mono"
                      onClick={() => {
                        if (!models.includes(qm)) setModels((prev) => [...prev, qm]);
                      }}
                    >
                      + {qm}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium text-[var(--fg-muted)]">{t("fieldToolMode")}</span>
                  <SelectDropdown
                    value={toolMode}
                    onValueChange={(v) => setToolMode(v as typeof toolMode)}
                    ariaLabel={t("fieldToolMode")}
                    shape="rect"
                    className="w-full"
                    options={[
                      { value: "auto", label: t("toolModeAuto") },
                      { value: "write_no_cmd", label: t("toolModeWriteNoCmd") },
                      { value: "read_only", label: t("toolModeReadOnly") },
                      { value: "disabled", label: t("toolModeDisabled") },
                    ]}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[12px] font-medium text-[var(--fg-muted)]" htmlFor="pm-rounds">
                    {t("fieldMaxToolRounds")}
                  </label>
                  <input
                    id="pm-rounds"
                    className={cn(INPUT_CLS, "font-mono tabular-nums")}
                    type="number"
                    min={1}
                    max={60}
                    value={maxRounds}
                    onChange={(e) => setMaxRounds(Number(e.target.value))}
                  />
                </div>
              </div>

              <div>
                <Button variant="ghost" size="xs" onClick={() => setAdvOpen((o) => !o)}>
                  <Icon
                    name="chevronRight"
                    size={12}
                    className={cn("transition-transform duration-150", advOpen && "rotate-90")}
                  />
                  <span>{t("fieldHeaders")}</span>
                </Button>
                {advOpen && (
                  <div className="mt-2 flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
                    <textarea
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2 font-mono text-[12px] text-[var(--fg)] outline-none focus:border-[var(--border-strong)]"
                      rows={2}
                      value={headersRaw}
                      placeholder='{"HTTP-Referer": "https://example.com"}'
                      onChange={(e) => {
                        draftGenRef.current += 1;
                        setHeadersRaw(e.target.value);
                      }}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] text-[var(--fg-muted)]">{t("fieldInsecureSsl")}</span>
                      <Switch
                        checked={insecureSsl}
                        ariaLabel={t("fieldInsecureSsl")}
                        onChange={(next) => {
                          draftGenRef.current += 1;
                          setInsecureSsl(next);
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </form>
          </ScrollBox>

          <div className="flex items-center justify-between border-t border-[var(--border)] px-5 py-3">
            <Button size="sm" disabled={testing || saving} onClick={() => void handleTest()}>
              <Icon name={testing ? "loader" : "refresh"} size={13} className={testing ? "animate-spin" : ""} />
              <span>{testing ? t("providerTesting") : t("providerTest")}</span>
            </Button>
            <div className="flex items-center gap-2">
              <Dialog.Close asChild>
                <Button variant="ghost" size="sm" disabled={saving}>
                  {t("modalCancel")}
                </Button>
              </Dialog.Close>
              <Button type="submit" form="provider-form" variant="primary" size="sm" disabled={saving || duplicateId}>
                {saving && <Icon name="loader" size={13} className="animate-spin" />}
                <span>{t("modalSave")}</span>
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ProvidersTab({
  app,
  providersData,
  modelsData,
  defaultModel,
  onBeginProviderMutation,
  onProvidersChanged,
  onRefreshModels,
  onRequestConfirm,
}: ProvidersTabProps) {
  const [modalState, setModalState] = useState<{ open: boolean; editId?: string; preset?: string }>({ open: false });
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());

  const items = providersData?.providers || [];
  const officialModels = (modelsData?.models || [])
    .filter((m) => (m.provider || "codex") === "codex")
    .slice(0, 8)
    .map((m) => m.id);
  const shownOfficial = officialModels.length ? officialModels : [defaultModel || "gpt-6.2-sol"];

  const toggleProvider = async (p: ProviderItem, nextEnabled: boolean) => {
    setTogglingIds((prev) => new Set(prev).add(p.id));
    const seq = onBeginProviderMutation();
    try {
      const data = await callTool<ProvidersPayload>(app, "codex_app_providers", {
        action: "toggle",
        provider_id: p.id,
        enabled: nextEnabled,
      });
      onProvidersChanged(data, seq);
      pushToast(
        nextEnabled ? t("providerToggledOn", { name: p.name }) : t("providerToggledOff", { name: p.name }),
        "ok",
      );
      void onRefreshModels();
    } catch (err) {
      pushToast(String(err), "err");
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(p.id);
        return next;
      });
    }
  };

  const testProvider = async (p: ProviderItem): Promise<boolean> => {
    try {
      const res = await callTool<ProviderTestPayload>(app, "codex_app_providers", {
        action: "test",
        provider_id: p.id,
      });
      const seq = onBeginProviderMutation();
      const latest = await callTool<ProvidersPayload>(app, "codex_app_providers", { action: "list" });
      onProvidersChanged(latest, seq);
      if (res.ok) {
        pushToast(t("providerTestOk", { name: p.name, ms: res.latency_ms || 0 }), "ok");
        return true;
      }
      pushToast(t("providerTestFail", { msg: res.message || "Error" }), "err");
      return false;
    } catch (err) {
      pushToast(t("providerTestFail", { msg: String(err) }), "err");
      return false;
    }
  };

  const editingProvider = modalState.editId ? items.find((p) => p.id === modalState.editId) : undefined;

  return (
    <div className="flex flex-col gap-4 animate-enter">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex max-w-[640px] flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--fg-muted)]">
              <Icon name="layers" size={13} />
            </span>
            <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("providersBannerTitle")}</h2>
          </div>
          <p className="m-0 text-[12px] leading-relaxed text-[var(--fg-muted)]">{t("providersBannerDesc")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => setModalState({ open: true, preset: "deepseek" })}>
            <Icon name="plus" size={13} />
            <span>{t("addDeepseek")}</span>
          </Button>
          <Button size="sm" onClick={() => setModalState({ open: true, preset: "custom" })}>
            <Icon name="plus" size={13} />
            <span>{t("addCustomRelay")}</span>
          </Button>
        </div>
      </Card>

      {/* Official Core Engine */}
      <Card className="flex flex-col gap-3 border-l-2 border-l-[var(--ok)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--ok)]/25 bg-[var(--ok-soft)] font-mono text-[12px] font-semibold text-[var(--ok-text)]">
              CX
            </div>
            <div className="flex flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="text-[13.5px] font-medium text-[var(--fg)]">{t("officialCardTitle")}</strong>
                <Pill tone="ok">
                  <Icon name="shieldCheck" size={11} />
                  {t("officialCardIsolated")}
                </Pill>
              </div>
              <span className="text-[12px] text-[var(--fg-muted)]">{t("officialCardSub")}</span>
            </div>
          </div>
          <Pill>{t("officialCardLock")}</Pill>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {shownOfficial.map((m) => (
            <span
              key={m}
              className="inline-flex h-6 items-center rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 font-mono text-[11.5px] text-[var(--fg-muted)]"
            >
              {m}
            </span>
          ))}
        </div>
      </Card>

      {/* Third-Party & Relay Providers */}
      {!items.length ? (
        <Card>
          <EmptyState icon="layers">
            <span className="block max-w-[420px]">{t("providerEmpty")}</span>
          </EmptyState>
        </Card>
      ) : (
        items.map((p) => {
          const isDs = p.kind === "deepseek";
          const toolLabel =
            p.tool_mode === "write_no_cmd"
              ? t("toolBadgeWriteNoCmd")
              : p.tool_mode === "read_only"
                ? t("toolBadgeReadOnly")
                : p.tool_mode === "disabled"
                  ? t("toolBadgeDisabled")
                  : t("toolBadgeAuto");
          return (
            <Card key={p.id} className={cn("flex flex-col gap-3 p-4", !p.enabled && "opacity-65")}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border font-mono text-[12px] font-semibold",
                      isDs
                        ? "border-[var(--accent)]/25 bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--purple)]/25 bg-[var(--purple-soft)] text-[var(--purple)]",
                    )}
                  >
                    {isDs ? "DS" : p.id.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-[13.5px] font-medium text-[var(--fg)]">{p.name}</strong>
                      <Pill tone={isDs ? "accent" : "purple"}>
                        {isDs ? t("presetDeepseek") : t("presetRelay")}
                      </Pill>
                      <Pill tone={p.enabled ? "ok" : "neutral"}>
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        {p.enabled ? t("providerEnabled") : t("providerDisabled")}
                      </Pill>
                      <Pill tone={p.tool_mode === "disabled" ? "warn" : "neutral"}>{toolLabel}</Pill>
                      {p.insecure_skip_verify && <Pill tone="warn">{t("sslSkippedBadge")}</Pill>}
                      {p.last_latency_ms != null && (
                        <Pill className="font-mono">
                          {p.last_check || "OK"} · {p.last_latency_ms}ms
                        </Pill>
                      )}
                    </div>
                    <span className="text-[12px] text-[var(--fg-subtle)]">
                      {t("providerRoutePrefix")}
                      <code className="font-mono text-[var(--fg)]">{p.id}/&lt;model&gt;</code>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <ActionButton
                    icon="refresh"
                    label={t("providerTest")}
                    busyLabel={t("providerTesting")}
                    onClick={() => testProvider(p)}
                  />
                  <Button size="xs" onClick={() => setModalState({ open: true, editId: p.id })}>
                    <Icon name="pencil" size={12} />
                    <span>{t("providerEdit")}</span>
                  </Button>
                  <Button
                    variant="danger"
                    size="xs"
                    onClick={() =>
                      onRequestConfirm({
                        title: t("providerDeleteConfirmTitle", { name: p.name }),
                        desc: t("providerDeleteConfirmDesc"),
                        confirmLabel: t("providerDeleteAction"),
                        danger: true,
                        onConfirm: async () => {
                          const seq = onBeginProviderMutation();
                          const data = await callTool<ProvidersPayload>(app, "codex_app_providers", {
                            action: "delete",
                            provider_id: p.id,
                          });
                          onProvidersChanged(data, seq);
                          pushToast(t("providerDeletedToast", { name: p.name }), "ok");
                          void onRefreshModels();
                        },
                      })
                    }
                  >
                    <Icon name="trash" size={12} />
                    <span>{t("providerDelete")}</span>
                  </Button>
                  <Switch
                    checked={p.enabled}
                    disabled={togglingIds.has(p.id)}
                    ariaLabel={p.name}
                    onChange={(next) => void toggleProvider(p, next)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 p-3 sm:grid-cols-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[11px] text-[var(--fg-subtle)]">{t("providerBaseUrl")}</span>
                  <span className="truncate font-mono text-[12px] text-[var(--fg)]" title={p.base_url}>
                    {p.base_url}
                  </span>
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[11px] text-[var(--fg-subtle)]">{t("providerApiKey")}</span>
                  <span className="truncate font-mono text-[12px] text-[var(--fg)]">{p.api_key_masked || "—"}</span>
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[11px] text-[var(--fg-subtle)]">{t("providerExposed")}</span>
                  <span className="text-[12px] text-[var(--fg)]">
                    {p.enabled ? t("providerExposedCount", { n: p.models.length }) : t("providerExposedPaused")}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {p.models.map((m) => {
                  const low = m.toLowerCase();
                  const isReasoning = low.includes("reasoner") || low.endsWith("-r1") || low.includes("thinking");
                  return (
                    <span
                      key={m}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[11.5px] text-[var(--fg-muted)]"
                    >
                      <span>
                        {p.id}/{m}
                      </span>
                      {isReasoning && <Pill tone="accent">{t("providerReasoningTag")}</Pill>}
                    </span>
                  );
                })}
              </div>
            </Card>
          );
        })
      )}

      {modalState.open && (
        <ProviderFormModal
          key={modalState.editId ? `edit:${modalState.editId}` : `add:${modalState.preset || ""}`}
          app={app}
          existing={editingProvider}
          existingIds={items.map((p) => p.id.toLowerCase())}
          initialPreset={modalState.preset}
          presets={providersData?.presets || {}}
          onBeginMutation={onBeginProviderMutation}
          onClose={() => setModalState({ open: false })}
          onSwitchToEdit={(targetId) => setModalState({ open: true, editId: targetId })}
          onSaved={(next, savedName, seq) => {
            onProvidersChanged(next, seq);
            setModalState({ open: false });
            pushToast(t("providerSavedToast", { name: savedName }), "ok");
            void onRefreshModels();
          }}
        />
      )}
    </div>
  );
}
