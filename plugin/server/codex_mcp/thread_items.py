"""Describe Codex app-server thread items for live progress and call details."""

from __future__ import annotations

import json
import re
from typing import Any
import uuid


def _text(value: Any) -> str:
    if value is None:
        return ""
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)


def _lines(values: Any) -> str:
    return "\n".join(map(_text, values)) if isinstance(values, list) else _text(values)


def _describe_command(item: dict[str, Any]) -> tuple[str, str, str]:
    command = _text(item.get("command"))
    output = _text(item.get("aggregatedOutput"))
    raw_actions = item.get("commandActions") or []
    actions = []
    for action in raw_actions:
        target = action.get("name") or action.get("path") or action.get("command")
        if action.get("type") == "read":
            actions.append(("read", f"Read {target or 'file'}"))
        elif action.get("type") == "listFiles":
            actions.append(("list", f"List {target or 'files'}"))
        elif action.get("type") == "search":
            query = action.get("query")
            label = f"Search for {query}" if query else f"Search {target or 'files'}"
            if query and action.get("path"):
                label += f" in {action['path']}"
            actions.append(("search", label))
    kind, label = actions[0] if actions else ("commandExecution", f"Run {command}" if command else "Run command")
    if len(actions) > 1:
        label += f" (+{len(actions) - 1})"
    exit_code = item.get("exitCode")
    if exit_code not in (None, 0):
        label = f"[exit {exit_code}] {label}"
    if not actions and output:
        tail = output.rstrip().rsplit("\n", 1)[-1].strip()[-100:]
        if tail:
            label = f"{label[:96]} · {tail}"
    detail = "\n".join(filter(None, [
        f"Command: {command}" if command else "",
        f"Directory: {item['cwd']}" if item.get("cwd") else "",
        f"Actions: {_text(raw_actions)}" if raw_actions else "",
        f"Exit code: {exit_code}" if exit_code is not None else "",
        output,
    ]))
    return kind, label, detail


def _describe_file_changes(item: dict[str, Any]) -> tuple[str, str]:
    changes = []
    details = []
    for change in item.get("changes") or []:
        operation = change.get("kind") or {}
        verb = {"add": "Add", "delete": "Delete", "update": "Update"}.get(operation.get("type"), "Change")
        description = f"{verb} {change.get('path') or 'file'}"
        if destination := operation.get("move_path") or operation.get("movePath"):
            description += f" → {destination}"
        changes.append(description)
        details.append("\n".join(filter(None, [description, _text(change.get("diff"))])))
    label = ", ".join(changes[:3]) or "Change files"
    if len(changes) > 3:
        label += f" (+{len(changes) - 3})"
    return label, "\n\n".join(details)


_METADATA = {
    "mcpToolCall": ("MCP", ("server", "tool"), ("arguments", "result", "error")),
    "dynamicToolCall": ("Tool", ("namespace", "tool"), ("arguments", "success", "contentItems", "error")),
    "webSearch": ("Web search", ("query",), ("action", "results")),
    "imageView": ("View image", ("path",), ()),
    "imageGeneration": ("Generate image", ("savedPath",), ("revisedPrompt", "failure")),
    "collabAgentToolCall": ("Agent", ("tool", "model"), ("reasoningEffort",)),
    "subAgentActivity": ("Subagent", ("kind", "model"), ("reasoningEffort",)),
}


def _describe_thread_item(item: dict[str, Any], completed: bool) -> dict[str, Any] | None:
    kind = item.get("type")
    if not isinstance(kind, str) or not kind or kind in {"userMessage", "hookPrompt"}:
        return None
    status = "running"
    if completed:
        failed = (
            item.get("exitCode") not in (None, 0)
            or item.get("status") in {"failed", "declined", "error"}
            or item.get("success") is False
            or bool(item.get("failure"))
        )
        status = "error" if failed else "done"
    label, detail = kind, ""
    if kind == "commandExecution":
        kind, label, detail = _describe_command(item)
    elif kind == "fileChange":
        label, detail = _describe_file_changes(item)
    elif kind == "reasoning":
        summary = _lines(item.get("summary"))
        label = next((line.strip() for line in summary.splitlines() if line.strip()), "Reasoning")
        label = re.split(r"(?<=[。！？])|(?<=[.!?])\s+", label, maxsplit=1)[0]
        detail = "\n\n".join(filter(None, (summary, _lines(item.get("content")))))
    elif kind in {"agentMessage", "plan"}:
        detail = _text(item.get("text"))
        label = next((line.strip() for line in detail.splitlines() if line.strip()),
                     "Agent message" if kind == "agentMessage" else "Plan")
    elif kind in _METADATA:
        prefix, label_keys, detail_keys = _METADATA[kind]
        subject = " / ".join(_text(item[key]) for key in label_keys if item.get(key))
        label = f"{prefix} · {subject}" if subject else prefix
        detail = "\n".join(f"{key}: {_text(item[key])}" for key in detail_keys if item.get(key) is not None)
    if len(detail) > 32000:
        detail = detail[:20000] + "\n...[truncated]...\n" + detail[-8000:]
    return {
        "step_id": str(item.get("id") or uuid.uuid4().hex), "kind": kind, "label": label[:200],
        "status": status, "detail": detail, "duration_ms": item.get("durationMs"),
    }
