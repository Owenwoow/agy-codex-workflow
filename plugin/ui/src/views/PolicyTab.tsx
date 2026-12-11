import { useEffect, useState } from "react";
import {
  Button,
  Card,
  ErrorBanner,
  Pill,
  SegmentedControl,
  SelectDropdown,
  SliderControl,
  Switch,
  type ConfirmState,
} from "../components/Primitives";
import { getLang, setLang, t, type Lang, type MessageKey } from "../i18n";
import { Icon, type IconName } from "../icons";
import { cn } from "../lib/utils";
import type { PolicyPayload, SettingDefinition, SettingValue } from "../types";

export type PolicyCategory = "model_routing" | "safety_git" | "ui_quota" | "session_providers";

const CATEGORIES: Array<{
  id: PolicyCategory;
  labelKey: MessageKey;
  icon: IconName;
  groups: string[];
}> = [
  { id: "model_routing", labelKey: "catModelRouting", icon: "waypoints", groups: ["routing"] },
  { id: "safety_git", labelKey: "catSafetyGit", icon: "shieldCheck", groups: ["safety"] },
  { id: "ui_quota", labelKey: "catUiQuota", icon: "gauge", groups: ["ui", "quota"] },
  { id: "session_providers", labelKey: "catSessionProviders", icon: "wrench", groups: ["session", "providers"] },
];

const GROUP_LABEL_KEYS: Record<string, MessageKey> = {
  routing: "groupRouting",
  safety: "groupSafety",
  ui: "groupUi",
  quota: "groupQuota",
  session: "groupSession",
  providers: "groupProviders",
};

interface PolicyTabProps {
  policy: PolicyPayload | null;
  policyError: string;
  availableModels: string[];
  initialCategory?: PolicyCategory | null;
  onCategoryConsumed?: () => void;
  pendingKeys: Map<string, SettingValue>;
  errorShakeKeys: Set<string>;
  onUpdateSetting: (key: string, value: SettingValue) => Promise<void>;
  onResetSettings: () => Promise<void>;
  onRequestConfirm: (state: ConfirmState) => void;
}

function StringSettingInput({
  def,
  value,
  disabled,
  availableModels,
  onCommit,
}: {
  def: SettingDefinition;
  value: string;
  disabled: boolean;
  availableModels: string[];
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  const dirty = draft.trim() !== value;
  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed !== value) onCommit(trimmed);
  };
  const isModelField = def.key.includes("model");
  const officialModels = isModelField
    ? availableModels.filter((m) => m && !m.includes("/"))
    : [];

  return (
    <div className="flex w-[min(280px,100%)] flex-col items-end gap-1.5">
      <div className="flex w-full items-center gap-1.5">
        <input
          type="text"
          value={draft}
          maxLength={def.max_len ?? 128}
          list={isModelField ? "policy-models-datalist" : undefined}
          disabled={disabled}
          aria-label={def[`label_${getLang()}`]}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          className="h-7 w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 font-mono text-[12px] text-[var(--fg)] outline-none transition-colors focus:border-[var(--border-strong)] focus:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-45"
        />
        {dirty && (
          <Button variant="primary" size="xs" disabled={disabled} onClick={commit}>
            {t("saveValue")}
          </Button>
        )}
      </div>
      {officialModels.length > 0 && (
        <SelectDropdown
          size="xs"
          value={officialModels.includes(value) ? value : ""}
          ariaLabel={t("pickDetectedModel")}
          className="w-full"
          options={[
            { value: "", label: t("pickDetectedModel") },
            ...officialModels.map((m) => ({ value: m, label: m })),
          ]}
          onValueChange={(next) => {
            if (next && next !== value && !disabled) {
              setDraft(next);
              onCommit(next);
            }
          }}
        />
      )}
    </div>
  );
}

export function PolicyTab({
  policy,
  policyError,
  availableModels,
  initialCategory,
  onCategoryConsumed,
  pendingKeys,
  errorShakeKeys,
  onUpdateSetting,
  onResetSettings,
  onRequestConfirm,
}: PolicyTabProps) {
  const [category, setCategory] = useState<PolicyCategory>("model_routing");
  const lang = getLang();

  useEffect(() => {
    if (initialCategory) {
      setCategory(initialCategory);
      onCategoryConsumed?.();
    }
  }, [initialCategory, onCategoryConsumed]);

  const activeCat = CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];
  const defs = policy?.definitions || [];

  const zone = policy?.quota_zone || "caution";
  const zoneTone = zone === "abundant" ? "ok" : zone === "exhausted" ? "danger" : "warn";
  const astraEnabled = Boolean(
    pendingKeys.get("enable_astra_model") ??
      policy?.values?.enable_astra_model ??
      policy?.enable_astra_model ??
      false,
  );
  const isAstraDependent = (key: string) => key === "default_astra_model";
  const summaryText = policy
    ? lang === "zh" && policy.recommended_routing_summary_zh
      ? policy.recommended_routing_summary_zh
      : policy.recommended_routing_summary
    : "";

  const renderControl = (def: SettingDefinition, extraDisabled = false) => {
    const pending = pendingKeys.has(def.key);
    const disabled = pending || extraDisabled;
    const val = pendingKeys.get(def.key) ?? policy?.values?.[def.key] ?? def.default;
    const label = def[`label_${lang}`];

    if (def.type === "bool") {
      return (
        <Switch
          checked={Boolean(val)}
          disabled={disabled}
          errorShake={errorShakeKeys.has(def.key)}
          ariaLabel={label}
          onChange={(next) => void onUpdateSetting(def.key, next)}
        />
      );
    }

    if (def.type === "enum" || def.key === "max_codex_concurrency") {
      const opts =
        def.options?.map((o) => ({ value: o.value, label: o[`label_${lang}`] })) ||
        Array.from({ length: (def.max ?? 3) - (def.min ?? 1) + 1 }, (_, i) => {
          const n = String(i + (def.min ?? 1));
          return { value: n, label: n };
        });
      return (
        <SegmentedControl
          size="sm"
          value={String(val)}
          disabled={disabled}
          ariaLabel={label}
          options={opts}
          onChange={(next) => void onUpdateSetting(def.key, def.type === "int" ? Number(next) : next)}
        />
      );
    }

    if (def.type === "int") {
      const unit = def.key.includes("quota") || def.key.includes("threshold") ? "%" : "";
      return (
        <SliderControl
          value={Number(val)}
          min={def.min ?? 0}
          max={def.max ?? 100}
          unit={unit}
          disabled={disabled}
          ariaLabel={label}
          onCommit={(next) => void onUpdateSetting(def.key, next)}
        />
      );
    }

    return (
      <StringSettingInput
        def={def}
        value={String(val ?? "")}
        disabled={disabled}
        availableModels={availableModels}
        onCommit={(next) => void onUpdateSetting(def.key, next)}
      />
    );
  };

  return (
    <div className="flex flex-col gap-4 animate-enter">
      {/* Live Effective Policy Banner */}
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--fg-muted)]">
              <Icon name="sliders" size={13} />
            </span>
            <h2 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">{t("policyPreview")}</h2>
          </div>
          {policy && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Pill tone={zoneTone}>
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {t(zone)}
                {policy.quota_remaining_percent != null ? ` · ${policy.quota_remaining_percent}%` : ""}
              </Pill>
              <Pill className="font-mono tabular-nums">
                {t("capacity")} {policy.active_codex_tasks}/{policy.effective_max_codex_concurrency}
              </Pill>
              <Pill tone={astraEnabled ? "purple" : "neutral"}>
                {t("astraModel")} · {t(astraEnabled ? "astraEnabled" : "astraSolOnly")}
              </Pill>
              {typeof policy.require_explicit_codex_auth === "boolean" && (
                <Pill tone={policy.require_explicit_codex_auth ? "ok" : "warn"}>
                  <Icon name={policy.require_explicit_codex_auth ? "shieldCheck" : "alertTriangle"} size={11} />
                  {t("authGateShort")} · {t(policy.require_explicit_codex_auth ? "authGateLocked" : "no")}
                </Pill>
              )}
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  onRequestConfirm({
                    title: t("resetDefaultsTitle"),
                    desc: t("resetDefaultsDesc"),
                    confirmLabel: t("resetDefaultsAction"),
                    onConfirm: onResetSettings,
                  })
                }
              >
                <Icon name="reset" size={11} />
                <span>{t("resetDefaults")}</span>
              </Button>
            </div>
          )}
        </div>
        {policyError ? (
          <ErrorBanner>
            <Icon name="alertCircle" size={14} />
            <span>{policyError}</span>
          </ErrorBanner>
        ) : policy ? (
          <p className="m-0 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">{summaryText}</p>
        ) : (
          <span className="skel h-5 w-3/5" />
        )}
      </Card>

      {/* Two-Pane Category Rail + Settings Cards */}
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[200px_minmax(0,1fr)]">
        <nav
          aria-label={t("navPolicy")}
          className="flex flex-row gap-1 overflow-x-auto no-scrollbar rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 md:sticky md:top-[70px] md:flex-col"
        >
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={cn(
                  "flex flex-none items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors cursor-pointer outline-none",
                  active
                    ? "bg-[var(--surface-active)] font-medium text-[var(--fg)]"
                    : "text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]",
                )}
              >
                <Icon name={cat.icon} size={14} className={active ? "text-[var(--fg)]" : "text-[var(--fg-subtle)]"} />
                <span className="whitespace-nowrap">{t(cat.labelKey)}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex flex-col gap-4">
          {!policy ? (
            <Card className="flex flex-col gap-3 p-4">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="skel h-12" />
              ))}
            </Card>
          ) : (
            activeCat.groups.map((grp) => {
              const items = defs.filter((d) => d.group === grp);
              if (!items.length && grp !== "ui") return null;
              return (
                <Card key={grp} className="flex flex-col p-4 animate-enter">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="m-0 text-[13.5px] font-medium text-[var(--fg)]">
                      {t(GROUP_LABEL_KEYS[grp] || "groupRouting")}
                    </h3>
                    {policy.config_path && (
                      <span className="hidden font-mono text-[11px] text-[var(--fg-subtle)] sm:inline">
                        {policy.config_path.split(/[\\/]/).pop()}
                      </span>
                    )}
                  </div>

                  <div className="divide-y divide-[var(--border)]">
                    {/* Display Language setting inside Panel & Retention group */}
                    {grp === "ui" && (
                      <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1">
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium text-[var(--fg)]">{t("uiLanguage")}</div>
                          <div className="mt-0.5 text-[12px] text-[var(--fg-muted)]">{t("uiLanguageDesc")}</div>
                        </div>
                        <SegmentedControl<Lang>
                          size="sm"
                          value={lang}
                          ariaLabel={t("uiLanguage")}
                          onChange={(next) => setLang(next)}
                          options={[
                            { value: "zh", label: t("langZh") },
                            { value: "en", label: t("langEn") },
                          ]}
                        />
                      </div>
                    )}

                    {items.map((def) => {
                      const depDisabled = !astraEnabled && isAstraDependent(def.key);
                      return (
                        <div
                          key={def.key}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0.5"
                        >
                          <div className={cn("min-w-0 flex-1", depDisabled && "opacity-55")}>
                            <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-[var(--fg)]">
                              <span>{def[`label_${lang}`]}</span>
                              {depDisabled && <Pill>{t("requiresAstra")}</Pill>}
                              {pendingKeys.has(def.key) && (
                                <Icon name="loader" size={12} className="animate-spin text-[var(--fg-subtle)]" />
                              )}
                            </div>
                            <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--fg-muted)]">
                              {def[`desc_${lang}`]}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center">{renderControl(def, depDisabled)}</div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      </div>

      <datalist id="policy-models-datalist">
        {availableModels.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
    </div>
  );
}
