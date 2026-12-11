export interface TokenUsage {
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
  reasoning_output_tokens: number;
  total_tokens: number;
}

export interface ChangedFile {
  path: string;
  status: string;
}

export interface CallStep {
  id?: string;
  status?: "running" | "done" | "error";
  duration_ms?: number | null;
  detail?: string;
  ts: string;
  kind: string;
  label: string;
}

export interface TelemetryDay {
  date: string;
  label: string;
  calls: number;
  tokens: number;
  failed: number;
}

export interface TelemetryDay30 extends TelemetryDay {
  completed?: number;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
  duration_ms: number;
}

export interface AuthAudit {
  verified: boolean;
  trigger_kind: "slash_team" | "slash_team_review" | "explicit_natural_language" | "auth_gate_off" | string;
  user_instruction_excerpt: string;
}

export interface PlanItem {
  step: string;
  status: string;
}

export interface CallFields {
  git_branch?: string | null;
  git_snapshot_ref?: string | null;
  git_root?: string | null;
  has_full_detail?: boolean;
  plan?: PlanItem[];
  plan_explanation?: string | null;
  auth_audit?: AuthAudit | null;
  prompt?: string;
  summary?: string;
}

export interface CodexCallPayload extends CallFields {
  call_id?: string;
  show_inline_card?: boolean;
  tool?: string;
  status?: string;
  job_id?: string;
  thread_id?: string;
  turn_id?: string;
  model?: string;
  reasoning_effort?: string;
  sandbox?: string;
  cwd?: string;
  duration_ms?: number;
  elapsed_ms?: number;
  token_usage?: TokenUsage | null;
  text?: string;
  summary_preview?: string;
  prompt_preview?: string;
  progress_note?: string;
  steps?: CallStep[];
  changed_files?: ChangedFile[];
  changed_files_count?: number;
  diff_stat?: string;
  error?: string;
  result?: CodexCallPayload | null;
}

export interface TelemetryModelBucket {
  model: string;
  provider?: string;
  provider_kind?: string;
  is_other?: boolean;
  calls: number;
  completed: number;
  failed: number;
  total_tokens: number;
  input_tokens?: number;
  cached_input_tokens?: number;
  output_tokens?: number;
  reasoning_output_tokens?: number;
  cache_hit_rate?: number;
  total_duration_ms: number;
  avg_duration_ms: number;
  efforts: Record<string, number>;
}

export interface TelemetryProjectBucket {
  project: string;
  calls: number;
  completed: number;
  failed: number;
  total_tokens: number;
  cached_input_tokens: number;
  total_duration_ms: number;
  files_changed_count: number;
  last_used?: string;
}

export interface TelemetryProviderBucket {
  provider: string;
  provider_kind: string;
  calls: number;
  completed: number;
  failed: number;
  total_tokens: number;
  cached_input_tokens: number;
}

export interface TelemetryToolBucket {
  tool: string;
  calls: number;
  completed: number;
  failed: number;
  total_tokens: number;
  files_changed_count: number;
}

export interface RecentHealthItem {
  call_id: string;
  status: string;
  model: string;
  tool: string;
  duration_ms: number;
  tokens: number;
  ts: string;
}

export interface TelemetryRecord extends CallFields {
  call_id: string;
  job_id?: string | null;
  timestamp: string;
  date: string;
  tool: string;
  status: string;
  provider?: string;
  provider_kind?: string;
  project?: string;
  session_key?: string | null;
  model: string;
  reasoning_effort: string;
  sandbox: string;
  cwd: string;
  thread_id?: string | null;
  duration_ms: number;
  elapsed_ms?: number;
  token_usage?: TokenUsage | null;
  tool_calls_count?: number;
  prompt_preview: string;
  summary_preview: string;
  progress_note?: string;
  steps?: CallStep[];
  changed_files?: ChangedFile[];
  changed_files_count?: number;
  diff_stat?: string;
  error?: string | null;
}

export type CallView = Partial<TelemetryRecord>;

export interface TelemetryStats {
  today_calls: number;
  today_tokens?: number;
  today_failed?: number;
  total_calls: number;
  success_count: number;
  failed_count: number;
  cancelled_count?: number;
  total_duration_ms?: number;
  avg_duration_ms: number;
  p95_duration_ms?: number;
  total_files_changed?: number;
  total_tool_calls?: number;
  daily_7d?: TelemetryDay[];
  daily_30d?: TelemetryDay30[];
  total_tokens: number;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
  reasoning_output_tokens: number;
  cache_hit_rate: number;
  by_model: TelemetryModelBucket[];
  by_project?: TelemetryProjectBucket[];
  by_provider?: TelemetryProviderBucket[];
  by_tool?: TelemetryToolBucket[];
  recent_health?: RecentHealthItem[];
  details_count?: number;
  truncated?: boolean;
}

export interface TelemetrySnapshot {
  active_calls: TelemetryRecord[];
  stats: TelemetryStats;
  history: TelemetryRecord[];
  quota?: QuotaPayload | null;
  focus?: {
    thread_id?: string | null;
    session_key?: string | null;
    project?: string | null;
  } | null;
  defaults: {
    default_model?: string | null;
    default_reasoning_effort?: string | null;
    codex_exe?: string | null;
  };
}

export interface ModelListPayload {
  configured_default_model?: string | null;
  models: {
    id: string;
    raw_id?: string;
    display_name: string;
    description: string;
    provider?: string;
    provider_name?: string;
    provider_kind?: string;
    default_reasoning_effort?: string | null;
    supported_reasoning_efforts: string[];
    is_cli_default: boolean | number | string;
    is_configured_default: boolean | number | string;
  }[];
}

export interface ThreadListPayload {
  action: "list";
  count: number;
  threads: {
    thread_id: string;
    provider?: string;
    provider_name?: string;
    provider_kind?: string;
    project?: string;
    session_key?: string | null;
    ephemeral?: boolean;
    model?: string | null;
    reasoning_effort?: string | null;
    cwd: string;
    turn_count: number;
  }[];
}

export interface ProviderItem {
  id: string;
  name: string;
  kind: "deepseek" | "relay" | string;
  enabled: boolean;
  base_url: string;
  key_mode: "raw" | "env";
  api_key_masked: string;
  has_api_key: boolean;
  models: string[];
  headers: Record<string, string>;
  insecure_skip_verify?: boolean;
  tool_mode?: "auto" | "write_no_cmd" | "read_only" | "disabled";
  max_tool_rounds?: number;
  last_latency_ms?: number | null;
  last_check?: string | null;
  updated_at?: string | null;
}

export interface ProviderPreset {
  id: string;
  name: string;
  kind: "deepseek" | "relay";
  base_url: string;
  models: string[];
}

export interface ProvidersPayload {
  action?: string;
  config_path: string;
  presets: Record<string, ProviderPreset>;
  providers: ProviderItem[];
  provider?: ProviderItem;
}

export interface ProviderTestPayload {
  action?: string;
  ok: boolean;
  provider_id?: string;
  latency_ms?: number;
  status_code?: number;
  model_count?: number | null;
  message: string;
}

export interface QuotaWindow {
  used_percent: number;
  remaining_percent: number;
  window_minutes: number;
  resets_at?: number | null;
}

export interface DeepSeekBalanceInfo {
  currency: string;
  total_balance: string;
  granted_balance?: string;
  topped_up_balance?: string;
}

export interface DeepSeekBalancePayload {
  available: boolean;
  configured?: boolean;
  provider_id?: string;
  provider_name?: string;
  is_available?: boolean;
  balances?: DeepSeekBalanceInfo[];
  fetched_at?: number;
  reason?: string;
}

export interface QuotaPayload {
  available: boolean;
  mode: "chatgpt_official" | "api_key" | "unavailable";
  ordinary_usage_allowed?: boolean;
  plan_type?: string | null;
  primary?: QuotaWindow | null;
  secondary?: QuotaWindow | null;
  reset_credits_available?: number;
  fetched_at?: number;
  reason?: string;
  deepseek_balance?: DeepSeekBalancePayload | null;
}

export interface SettingDefinition {
  key: string;
  type: "bool" | "int" | "enum" | "string";
  min?: number;
  max?: number;
  max_len?: number;
  options?: { value: string; label_zh: string; label_en: string }[];
  default: boolean | number | string;
  group: string;
  label_zh: string;
  label_en: string;
  desc_zh: string;
  desc_en: string;
}

export type SettingValue = boolean | number | string;

export interface SettingsPayload {
  action?: string;
  config_path: string;
  values: Record<string, SettingValue>;
  definitions: SettingDefinition[];
}

export interface PolicyPayload extends SettingsPayload {
  quota_zone: "abundant" | "caution" | "low" | "exhausted";
  quota_remaining_percent: number | null;
  active_codex_tasks: number;
  effective_max_codex_concurrency: number;
  enable_astra_model?: boolean;
  require_explicit_codex_auth?: boolean;
  default_sol_model?: string;
  default_astra_model?: string;
  default_reasoning_effort?: string;
  git_main_branch_guard?: boolean;
  git_pre_dispatch_snapshot?: boolean;
  recommended_routing_summary: string;
  recommended_routing_summary_zh?: string;
}

export interface HandoffItem {
  project: string;
  path: string;
  title: string;
  status?: string;
  updated_at?: string;
  owner?: string;
  workspace?: string;
  modified_at: string;
  content: string;
  truncated: boolean;
}

export interface HandoffsPayload {
  handoffs_dir: string;
  items: HandoffItem[];
}

export interface HealthPayload {
  ok: boolean;
  server_version?: string;
  python_version?: string;
  protocol?: string;
  official_binary?: boolean;
  external_proxy?: boolean;
  telemetry_storage?: string;
  auth_mode?: string;
  codex_exe?: string | null;
  user_agent?: string | null;
  account?: { type?: string | null; plan_type?: string | null };
  configured_default_model?: string | null;
  configured_default_reasoning_effort?: string | null;
  model_count?: number;
  ui_bundles?: Record<string, { path: string; exists: boolean; size_bytes: number }>;
  errors?: string[];
}
