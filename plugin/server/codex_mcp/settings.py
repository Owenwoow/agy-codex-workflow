"""Declarative, extensible local settings & feature toggle store for CodexMCP (v5)."""

from __future__ import annotations

from copy import deepcopy
import json
import os
from pathlib import Path
import threading
from typing import Any

from codex_mcp.paths import data_file, legacy_config_dir, plugin_data_dir


def _setting(
    key: str, kind: str, default: Any, group: str,
    label_zh: str, label_en: str, desc_zh: str, desc_en: str, **constraints: Any,
) -> dict[str, Any]:
    return {
        "key": key, "type": kind, "default": default, "group": group,
        "label_zh": label_zh, "label_en": label_en, "desc_zh": desc_zh, "desc_en": desc_en,
        **constraints,
    }


def _options(*items: tuple[str, str, str]) -> list[dict[str, str]]:
    return [{"value": value, "label_zh": zh, "label_en": en} for value, zh, en in items]


SETTING_DEFINITIONS: list[dict[str, Any]] = [
    # --- Group: routing (模型与调度) ---
    _setting(
        "default_sol_model", "string", "gpt-6.2-sol", "routing",
        "默认主力模型 (Sol)", "Default Sol Model",
        "日常派发给 Codex 时默认使用的主力模型 ID。",
        "Primary official Codex model ID used by default.",
        max_len=128,
    ),
    _setting(
        "enable_astra_model", "bool", False, "routing",
        "开启高阶模型 (Astra)", "Enable Astra Model",
        "默认关闭以节省额度，所有官方 Codex 任务统一使用主力 Sol 模型；开启后可对高难度任务或升档重试选用 Astra 模型。",
        "Off by default to conserve quota by routing all official Codex tasks to Sol. Enable to allow Astra for complex tasks or escalations.",
    ),
    _setting(
        "default_astra_model", "string", "gpt-6.2-astra", "routing",
        "高阶模型 ID (Astra)", "Default Astra Model",
        "开启 Astra 模型后使用的高阶模型 ID。",
        "Official Astra model ID used when Astra is enabled.",
        max_len=128,
    ),
    _setting(
        "default_reasoning_effort", "enum", "high", "routing",
        "默认推理强度", "Default Reasoning Effort",
        "设置派发给 Codex 时的默认推理强度。",
        "Default reasoning effort passed to Codex tasks.",
        options=_options(("low", "低", "Low"), ("medium", "中", "Medium"), ("high", "高", "High"), ("xhigh", "极高", "Extra High")),
    ),
    _setting(
        "low_quota_threshold", "int", 15, "routing",
        "低额度提醒水位", "Low Quota Alert Threshold",
        "官方订阅剩余额度低于此百分比时提示额度偏紧，按需切换单兵或节省使用。",
        "Warn when remaining official Codex quota falls below this percentage.",
        min=5, max=40,
    ),
    _setting(
        "max_codex_concurrency", "int", 1, "routing",
        "同时运行上限", "Max Concurrent Codex Tasks",
        "限制同一时刻并行执行的官方 Codex 任务数（默认 1 路专心完成，超出时自动排队）。",
        "Maximum number of official Codex tasks running simultaneously (defaults to 1; extras queue automatically).",
        min=1, max=3,
    ),
    # --- Group: safety (安全与 Git) ---
    _setting(
        "require_explicit_codex_auth", "bool", True, "safety",
        "强制显式用户授权才可调用 Codex", "Require Explicit User Authorization",
        "默认开启。严禁自启动配置或私自调用 Codex；仅当用户自然语言明确指示用 Codex 操作，或显式触发 /team / /team-review 并携带授权凭证时才放行。",
        "Enabled by default. Blocks auto-start or unsolicited Codex calls unless user_authorization proves explicit natural-language consent or /team(/team-review).",
    ),
    _setting(
        "git_main_branch_guard", "bool", True, "safety",
        "主分支写入提醒", "Main Branch Guard",
        "当前位于 main / master 分支准备派发写任务时，先提醒是否切出新分支。",
        "Remind to branch out before dispatching workspace-write tasks on main/master.",
    ),
    _setting(
        "git_pre_dispatch_snapshot", "bool", True, "safety",
        "派发前 Git 静默快照", "Pre-dispatch Git Snapshot",
        "在写任务执行前后台自动记录当前工作区快照（不污染 git stash），出问题时可随时对比或回滚。",
        "Automatically capture a non-intrusive Git snapshot before each write task for safe inspection or rollback.",
    ),
    # --- Group: quota & ui (面板与额度显示) ---
    {
        "key": "show_codex_quota",
        "type": "bool",
        "default": True,
        "group": "quota",
        "label_zh": "显示 Codex 官方额度（5h / 周额度）",
        "label_en": "Show Official Codex Quota (5h / Weekly)",
        "desc_zh": "在概览页顶部展示 OpenAI 官方订阅窗口剩余额度与重置倒计时。",
        "desc_en": "Show official 5-hour and weekly rate-limit gauges on the Overview tab.",
    },
    {
        "key": "show_deepseek_balance",
        "type": "bool",
        "default": True,
        "group": "quota",
        "label_zh": "显示 DeepSeek 官方账户余额",
        "label_en": "Show DeepSeek Official Balance",
        "desc_zh": "通过公开 GET /user/balance 接口在额度区并排展示已启用 DeepSeek 账号余额。",
        "desc_en": "Fetch and display account balance via GET /user/balance alongside Codex quota.",
    },
    {
        "key": "fresh_quota_on_open",
        "type": "bool",
        "default": True,
        "group": "quota",
        "label_zh": "打开面板时实时刷新额度（跳过旧缓存）",
        "label_en": "Always Fetch Live Quota on Open",
        "desc_zh": "每次打开监控大盘时强制请求最新额度，避免先显示历史缓存数字。",
        "desc_en": "Force a live quota refresh whenever opening the dashboard instead of showing cached values.",
    },
    _setting(
        "show_inline_card", "bool", True, "ui",
        "显示行内任务卡", "Show Inline Task Card",
        "为 Codex 派发工具绑定对话行内进度卡片。",
        "Attach the inline task card to Codex dispatch tools.",
    ),
    _setting(
        "detail_retention_limit", "int", 100, "ui",
        "任务详情保留条数", "Task Detail Retention",
        "按最近修改时间保留指定数量的完整调用详情。",
        "Keep this many full call detail records by modification time.",
        min=20, max=500,
    ),
    # --- Group: session & providers (会话与模型源权限) ---
    {
        "key": "ephemeral_threads",
        "type": "bool",
        "default": True,
        "group": "session",
        "label_zh": "MCP 默认使用临时会话（Ephemeral）",
        "label_en": "Use Ephemeral MCP Threads by Default",
        "desc_zh": "避免自动任务写入 Codex 桌面端「最近」会话历史，保持侧栏干净（环境变量 CODEX_PERSIST_THREADS 可覆盖）。",
        "desc_en": "Keep MCP calls out of Codex Desktop's Recent history list (CODEX_PERSIST_THREADS overrides).",
    },
    {
        "key": "allow_external_workspace_write",
        "type": "bool",
        "default": True,
        "group": "providers",
        "label_zh": "允许第三方/中转站模型修改工作区代码",
        "label_en": "Allow Third-Party Workspace Write",
        "desc_zh": "开启后，支持 OpenAI 工具调用的 DeepSeek/中转模型可通过 codex_run_task / codex_start_task 修改代码；关闭则强制全量中转站仅只读。",
        "desc_en": "Allow enabled third-party/relay models supporting tool calling to edit files via codex_run_task / codex_start_task.",
    },
    {
        "key": "allow_external_run_command",
        "type": "bool",
        "default": True,
        "group": "providers",
        "label_zh": "允许第三方/中转站模型执行终端命令",
        "label_en": "Allow Third-Party Shell Commands",
        "desc_zh": "关闭后，第三方模型仍可读写与编辑文件，但禁止调用 run_command 执行本机命令。",
        "desc_en": "When disabled, third-party models can still read/edit files but run_command shell execution is blocked.",
    },
]

_KNOWN_DEFS: dict[str, dict[str, Any]] = {item["key"]: item for item in SETTING_DEFINITIONS}


def _validation_error(spec: dict[str, Any], value: Any) -> str | None:
    kind = spec["type"]
    if kind == "bool" and type(value) is not bool:
        return "must be a boolean"
    if kind == "int" and (type(value) is not int or not spec["min"] <= value <= spec["max"]):
        return f"must be an integer between {spec['min']} and {spec['max']}"
    if kind == "enum":
        options = [option["value"] for option in spec["options"]]
        if not isinstance(value, str) or value not in options:
            return f"must be one of: {', '.join(options)}"
    if kind == "string" and (not isinstance(value, str) or len(value) > spec["max_len"]):
        return f"must be a string of at most {spec['max_len']} characters"
    return None


class SettingsStore:
    """Thread-safe JSON store for declarative workflow settings."""

    def __init__(self, path: Path | None = None, *, data_dir: Path | None = None) -> None:
        root = plugin_data_dir(data_dir)
        name = "workflow-settings.json" if root is not None else "codex-mcp-settings.json"
        self.path = path or data_file("CODEX_SETTINGS_FILE", name, root or legacy_config_dir())
        source = self.path
        if root and path is None and not os.environ.get("CODEX_SETTINGS_FILE", "").strip() and not source.exists():
            legacy_name = "codex-mcp-settings.json"
            local_legacy = root / legacy_name
            source = local_legacy if local_legacy.exists() else legacy_config_dir() / legacy_name
        self._lock = threading.Lock()
        self._values: dict[str, Any] = {d["key"]: d["default"] for d in SETTING_DEFINITIONS}
        self._load_locked(source)

    def _load_locked(self, source: Path) -> None:
        try:
            raw = json.loads(source.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        vals = raw.get("values") if isinstance(raw, dict) and isinstance(raw.get("values"), dict) else raw
        if not isinstance(vals, dict):
            return
        for key, spec in _KNOWN_DEFS.items():
            if key in vals and _validation_error(spec, vals[key]) is None:
                self._values[key] = vals[key]

    def _save_locked(self, values: dict[str, Any]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(
            json.dumps({"version": 1, "values": values}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        tmp.replace(self.path)

    def get_value(self, key: str, default: Any = None) -> Any:
        with self._lock:
            return self._values.get(key, default)

    def get_bool(self, key: str, default: bool = False) -> bool:
        value = self.get_value(key)
        return value if type(value) is bool else default

    def get_int(self, key: str, default: int = 0) -> int:
        value = self.get_value(key)
        return value if type(value) is int else default

    def get_str(self, key: str, default: str = "") -> str:
        value = self.get_value(key)
        return value if isinstance(value, str) else default

    def _snapshot_locked(self) -> dict[str, Any]:
        return {
            "config_path": str(self.path),
            "values": self._values.copy(),
            "definitions": deepcopy(SETTING_DEFINITIONS),
        }

    def get_all(self) -> dict[str, Any]:
        with self._lock:
            return self._snapshot_locked()

    def update(self, updates: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(updates, dict):
            raise ValueError("Parameter 'values' must be an object.")
        with self._lock:
            for key, val in updates.items():
                spec = _KNOWN_DEFS.get(key)
                if spec is None:
                    raise ValueError(f"Unknown setting key: {key}")
                if error := _validation_error(spec, val):
                    raise ValueError(f"Setting '{key}' {error}.")
            values = {**self._values, **updates}
            self._save_locked(values)
            self._values = values
            return self._snapshot_locked()

    def reset_defaults(self) -> dict[str, Any]:
        with self._lock:
            values = {d["key"]: d["default"] for d in SETTING_DEFINITIONS}
            self._save_locked(values)
            self._values = values
            return self._snapshot_locked()
