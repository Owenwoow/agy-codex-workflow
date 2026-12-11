"""Explicit user authorization gate, lightweight prompt guard, and runtime footer builder (v5)."""

from __future__ import annotations

import re
from typing import Any


RUNTIME_CONTEXT_MARKER = "[AGY-Codex Runtime Context]"

_PLACEHOLDER_VALUES = frozenset({
    "todo", "tbd", "n/a", "na", "none", "null", "nil", "...", "xxx", "test", "fix", "update",
    "待定", "暂无", "无", "略", "同上", "如上", "优化一下", "修一下", "改一下", "帮我改", "看一下", "处理一下",
})

_AUTH_TRIGGER_KINDS = frozenset({"slash_team", "slash_team_review", "explicit_natural_language"})
_AUTH_FORBIDDEN_EXCERPTS = _PLACEHOLDER_VALUES | frozenset({
    "auto", "autostart", "self", "default", "system", "init", "automatic", "implicit",
    "自动", "自启动", "默认", "系统", "自动配置", "自行决定", "顺手",
})

USER_AUTH_INPUT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "description": (
        "MANDATORY explicit user authorization proof (required when require_explicit_codex_auth=true). "
        "NEVER auto-start, auto-configure, or call Codex on your own initiative. Only populate this when "
        "the user explicitly requested Codex in natural language or invoked /team or /team-review."
    ),
    "properties": {
        "trigger_kind": {
            "type": "string",
            "enum": ["slash_team", "slash_team_review", "explicit_natural_language"],
            "description": "Exact explicit user trigger that authorized this Codex invocation.",
        },
        "user_instruction_excerpt": {
            "type": "string",
            "minLength": 2,
            "maxLength": 240,
            "description": "Verbatim short quote from the user's message explicitly requesting Codex or /team.",
        },
    },
    "required": ["trigger_kind", "user_instruction_excerpt"],
    "additionalProperties": False,
}


def _clean_str(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _normalize_compact(text: str) -> str:
    return re.sub(r"[\s`*_~'\".,;:!?。，；：！？()（）\[\]【】-]+", "", text).casefold()


def _is_placeholder(text: str) -> bool:
    norm = _normalize_compact(text)
    return not norm or norm in _PLACEHOLDER_VALUES


def validate_user_authorization(
    user_authorization: dict[str, Any] | None,
    *,
    require_explicit_auth: bool = True,
) -> dict[str, Any]:
    """Enforce explicit user authorization before any Codex model invocation."""
    if user_authorization is None:
        if require_explicit_auth:
            raise ValueError(
                "[Auth Gate Blocked] 严禁自启动或未经用户明确授权调用 Codex！"
                "仅当用户用自然语言明确要求让 Codex 操作，或显式触发 /team、/team-review 时才允许调用，"
                "并且必须传入 user_authorization: {trigger_kind, user_instruction_excerpt}（逐字摘录用户授权指令）。"
            )
        return {
            "verified": False,
            "trigger_kind": "auth_gate_off",
            "user_instruction_excerpt": "",
        }

    if not isinstance(user_authorization, dict):
        raise ValueError(
            "[Auth Gate Blocked] Parameter 'user_authorization' must be an object with "
            "'trigger_kind' and 'user_instruction_excerpt'."
        )

    trigger_kind = _clean_str(user_authorization.get("trigger_kind"))
    excerpt = _clean_str(user_authorization.get("user_instruction_excerpt"))

    if trigger_kind not in _AUTH_TRIGGER_KINDS:
        raise ValueError(
            "[Auth Gate Blocked] user_authorization.trigger_kind 必须为 "
            "'slash_team' | 'slash_team_review' | 'explicit_natural_language' 之一。"
        )
    norm_excerpt = _normalize_compact(excerpt)
    if len(excerpt) < 2 or not norm_excerpt or norm_excerpt in _AUTH_FORBIDDEN_EXCERPTS:
        raise ValueError(
            "[Auth Gate Blocked] user_authorization.user_instruction_excerpt 必须逐字摘录"
            "用户明确要求启用 Codex 或触发 /team 的原话（禁止空值或 auto/默认 等占位词）。"
        )
    return {
        "verified": True,
        "trigger_kind": trigger_kind,
        "user_instruction_excerpt": excerpt[:200],
    }


def sanitize_auth_audit(raw: Any, *, include_content: bool = True) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    excerpt = (
        str(raw.get("user_instruction_excerpt") or "")[:200]
        if include_content and isinstance(raw.get("user_instruction_excerpt"), str)
        else ""
    )
    return {
        "verified": bool(raw.get("verified", False)),
        "trigger_kind": str(raw.get("trigger_kind") or "")[:40],
        "user_instruction_excerpt": excerpt,
    }


def validate_prompt_sanity(prompt: str | None, *, sandbox: str, is_followup: bool = False) -> str:
    """Reject empty or placeholder prompts with zero structural schema tax."""
    cleaned = _clean_str(prompt)
    if not cleaned:
        raise ValueError("Parameter 'prompt' must be a non-empty string.")
    if sandbox != "workspace-write":
        return cleaned

    compact = _normalize_compact(cleaned)
    min_len = 4 if is_followup else 12
    if _is_placeholder(cleaned) or len(compact) < min_len:
        if is_followup:
            raise ValueError(
                "[Prompt Guard] 返工反馈过于笼统，请说明实测现象与期望效果后再发给 Codex。"
            )
        raise ValueError(
            "[Prompt Guard] 需求描述过于简略，请写清业务背景、具体需求与预期效果后再派发给 Codex（本次未消耗额度）。"
        )
    return cleaned


def build_wire_prompt(
    display_prompt: str,
    *,
    sandbox: str,
    is_followup: bool = False,
    git_branch: str | None = None,
    dirty_files: list[str] | None = None,
) -> str:
    """Append an idempotent, concise runtime context footer for workspace-write turns."""
    if sandbox != "workspace-write":
        return display_prompt
    if RUNTIME_CONTEXT_MARKER in display_prompt:
        return display_prompt

    if is_followup:
        footer = (
            f"\n\n---\n{RUNTIME_CONTEXT_MARKER} · Follow-up\n"
            "- 同线程继续实施：已获用户授权直接修改与复测，严禁擅自 git commit/push 或破坏无关未提交改动。\n"
            "- 完成后精简汇报：修正了什么、改动文件及复测结果。"
        )
        return display_prompt + footer

    branch_part = f"当前 Git 分支：`{git_branch}`；" if git_branch else ""
    dirty = [p for p in (dirty_files or []) if isinstance(p, str) and p.strip()]
    if dirty:
        shown = ", ".join(f"`{p}`" for p in dirty[:20])
        suffix = f"（其余 {len(dirty) - 20} 项已省略）" if len(dirty) > 20 else ""
        dirty_part = f"开工前已有未提交改动（严禁覆盖、丢弃或 revert）：{shown}{suffix}"
    else:
        dirty_part = "开工前无未提交改动（或非 Git 仓库）"

    footer = (
        f"\n\n---\n{RUNTIME_CONTEXT_MARKER}\n"
        "- 已获用户确认开工，请直接完成探索、设计与实施，不要反问是否确认开工。\n"
        f"- {branch_part}{dirty_part}\n"
        "- 具体改哪些文件、代码如何组织及未指定的页面样式与交互细节，由你结合仓库自主决策并高质量实现。\n"
        "- 除非上方需求明确授权，禁止执行 `git commit`、`git push` 或改写分支历史；同一报错连续 2 轮无进展即停止盲改并如实上报。\n"
        "- 完成后请运行必要的构建或测试，并精简汇报：做了什么、改动文件清单、实际验证命令与结果、遗留风险（无则略）。"
    )
    return display_prompt + footer


def prepare_dispatch_prompt(
    *,
    prompt: str | None,
    sandbox: str,
    is_followup: bool = False,
    git_branch: str | None = None,
    dirty_files: list[str] | None = None,
) -> dict[str, str]:
    """Validate prompt sanity and produce separate display_prompt and wire_prompt variants."""
    display_prompt = validate_prompt_sanity(prompt, sandbox=sandbox, is_followup=is_followup)
    wire_prompt_first = build_wire_prompt(
        display_prompt,
        sandbox=sandbox,
        is_followup=False,
        git_branch=git_branch,
        dirty_files=dirty_files,
    )
    wire_prompt = (
        build_wire_prompt(
            display_prompt,
            sandbox=sandbox,
            is_followup=True,
            git_branch=git_branch,
            dirty_files=dirty_files,
        )
        if is_followup
        else wire_prompt_first
    )
    return {
        "display_prompt": display_prompt,
        "wire_prompt": wire_prompt,
        "wire_prompt_first": wire_prompt_first,
    }
