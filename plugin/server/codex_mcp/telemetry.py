"""Thread-safe active call tracker and cached local JSONL telemetry store."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
import json
import math
import os
from pathlib import Path
import threading
import time
from typing import Any
import uuid

from codex_mcp.dispatch_guard import sanitize_auth_audit
from codex_mcp.detail_store import CallDetailStore
from codex_mcp.paths import data_file, legacy_config_dir, plugin_data_dir


def _normalize_token_usage(raw: dict[str, Any] | None) -> dict[str, int] | None:
    if not isinstance(raw, dict):
        return None
    input_tokens = int(raw.get("inputTokens") or raw.get("input_tokens") or 0)
    cached_tokens = int(raw.get("cachedInputTokens") or raw.get("cached_input_tokens") or 0)
    output_tokens = int(raw.get("outputTokens") or raw.get("output_tokens") or 0)
    reasoning_tokens = int(raw.get("reasoningOutputTokens") or raw.get("reasoning_output_tokens") or 0)
    total_tokens = int(raw.get("totalTokens") or raw.get("total_tokens") or (input_tokens + output_tokens))
    return {
        "input_tokens": input_tokens,
        "cached_input_tokens": cached_tokens,
        "output_tokens": output_tokens,
        "reasoning_output_tokens": reasoning_tokens,
        "total_tokens": total_tokens,
    }


class TelemetryStore:
    """Thread-safe active call tracker and persistent local JSONL call history store."""

    MAX_RECORDS = 2000
    TRIM_THRESHOLD = 2200
    ACTIVE_STEPS = 60
    HISTORY_STEPS = 40
    # MCP carries list data both as structured content and as a JSON text fallback.
    SNAPSHOT_BYTES = 300 * 1024

    def __init__(
        self, path: Path | None = None, *, data_dir: Path | None = None,
        retention_getter: Callable[[], int] = lambda: 100,
    ) -> None:
        root = plugin_data_dir(data_dir)
        self.path = path or data_file("CODEX_TELEMETRY_FILE", "codex-mcp-telemetry.jsonl", root or legacy_config_dir())
        self.details = CallDetailStore(
            data_file("CODEX_CALL_DETAILS_DIR", "call-details", root or self.path.parent), retention_getter,
        )
        self.enabled = os.environ.get("CODEX_TELEMETRY", "1").lower() not in {"0", "false", "no"}
        self.include_content = os.environ.get("CODEX_TELEMETRY_CONTENT", "1").lower() not in {"0", "false", "no"}
        self._lock = threading.Lock()
        self._active: dict[str, dict[str, Any]] = {}
        self._cached_sig: tuple[int, int] | None = None
        self._cached_records: list[dict[str, Any]] = []
        self._cached_stats_key: tuple[tuple[int, int] | None, str] | None = None
        self._cached_stats_payload: dict[str, Any] | None = None
        self._appends_since_trim = 0

    def start_call(
        self,
        *,
        tool: str,
        model: str | None,
        reasoning_effort: str | None,
        sandbox: str,
        cwd: str,
        prompt: str,
        thread_id: str | None = None,
        job_id: str | None = None,
        provider: str = "codex",
        provider_kind: str = "official",
        project: str = "",
        session_key: str | None = None,
        git_branch: str | None = None,
        status: str = "running",
        auth_audit: dict[str, Any] | None = None,
    ) -> str:
        call_id = uuid.uuid4().hex[:12]
        now_dt = datetime.now().astimezone()
        now_mono = time.monotonic()
        clean_auth_audit = sanitize_auth_audit(auth_audit, include_content=self.include_content)
        entry: dict[str, Any] = {
            "call_id": call_id,
            "job_id": job_id,
            "tool": tool,
            "status": status,
            "timestamp": now_dt.isoformat(timespec="seconds"),
            "started_mono": now_mono,
            "last_activity_mono": now_mono,
            "provider": provider or "codex",
            "provider_kind": provider_kind or "official",
            "project": project or "",
            "session_key": session_key or None,
            "model": model,
            "reasoning_effort": reasoning_effort,
            "sandbox": sandbox,
            "cwd": cwd,
            "thread_id": thread_id,
            "prompt_preview": (prompt or "")[:240] if self.include_content else "",
            "progress_note": "queued" if status == "queued" else "initializing",
            "steps": [],
            "plan": [],
            "plan_explanation": None,
            "git_branch": git_branch,
            "git_snapshot_ref": None,
            "auth_audit": clean_auth_audit,
            "has_full_detail": True,
        }
        with self._lock:
            self._active[call_id] = entry
            fields = {k: v for k, v in entry.items() if k not in {"steps", "started_mono", "last_activity_mono", "auth_audit"}}
            fields.pop("call_id")
            self.details.start_call(
                call_id,
                prompt=prompt,
                include_content=self.include_content,
                auth_audit=clean_auth_audit,
                **fields,
            )
        return call_id

    def update_call(self, call_id: str, **fields: Any) -> None:
        with self._lock:
            entry = self._active.get(call_id)
            if not entry:
                return
            entry["last_activity_mono"] = time.monotonic()
            if not self.include_content:
                fields.pop("progress_note", None)
            fields = {k: v for k, v in fields.items() if v is not None or k in {"git_branch", "git_snapshot_ref"}}
            for k, v in fields.items():
                entry[k] = v[:200] if k == "progress_note" else v
            self.details.update_call(call_id, **fields)

    def record_step(self, call_id: str, kind: str, label: str) -> None:
        self.upsert_step(call_id, step_id=uuid.uuid4().hex, kind=kind, label=label, status="done")

    def upsert_step(
        self, call_id: str, *, step_id: str, kind: str, label: str, status: str = "running",
        detail: str = "", duration_ms: int | None = None,
    ) -> list[dict[str, Any]] | None:
        if not self.include_content:
            label, detail = kind, ""
        with self._lock:
            entry = self._active.get(call_id)
            if entry is None:
                return None
            entry["last_activity_mono"] = time.monotonic()
            step = {
                "id": step_id, "kind": kind, "label": label, "status": status, "duration_ms": duration_ms,
                "ts": datetime.now().astimezone().isoformat(timespec="seconds"),
            }
            if detail:
                step["detail"] = detail
            is_new = self.details.upsert_step(call_id, step)
            compact = {**step, "label": label[:200]}
            compact.pop("detail", None)
            steps = entry["steps"]
            if is_new:
                steps.append(compact)
                del steps[:-self.ACTIVE_STEPS]
            else:
                for index, previous in enumerate(steps):
                    if previous["id"] == step_id:
                        steps[index] = {**compact, "ts": previous["ts"]}
                        break
            entry["progress_note"] = compact["label"]
            return steps.copy()

    def update_plan(self, call_id: str, plan: list[dict[str, str]], explanation: str | None = None) -> None:
        with self._lock:
            entry = self._active.get(call_id)
            if entry is None:
                return
            entry["last_activity_mono"] = time.monotonic()
            full_plan = [{"step": item["step"] if self.include_content else "", "status": item["status"]} for item in plan]
            explanation = explanation if self.include_content else None
            entry["plan"] = [{"step": item["step"][:200], "status": item["status"]} for item in full_plan[:60]]
            entry["plan_explanation"] = explanation[:400] if explanation is not None else None
            self.details.update_call(call_id, plan=full_plan, plan_explanation=explanation)

    def get_detail(self, call_id: str) -> dict[str, Any] | None:
        detail = self.details.get_detail(call_id)
        if detail is None or self.include_content:
            return detail
        self._hide_content(detail)
        detail.pop("brief_sections", None)
        detail.update(prompt="", summary="")
        return detail

    def discard_call(self, call_id: str) -> None:
        with self._lock:
            self._active.pop(call_id, None)
            self.details.finish_call(call_id, persist=False)

    @staticmethod
    def _hide_content(record: dict[str, Any]) -> None:
        record.update(prompt_preview="", summary_preview="", progress_note="", diff_stat="", error=None, plan_explanation=None)
        record.pop("brief_audit", None)
        record.pop("scope_audit", None)
        record.pop("brief_sections", None)
        if record.get("auth_audit") is not None:
            record["auth_audit"] = sanitize_auth_audit(record.get("auth_audit"), include_content=False)
        raw_steps = record.get("steps")
        record["steps"] = [
            {**{k: v for k, v in step.items() if k != "detail"}, "label": str(step.get("kind") or "step")}
            for step in (raw_steps if isinstance(raw_steps, list) else [])
            if isinstance(step, dict)
        ]
        raw_plan = record.get("plan")
        record["plan"] = [
            {"step": "", "status": str(item.get("status") or "pending")}
            for item in (raw_plan if isinstance(raw_plan, list) else [])
            if isinstance(item, dict)
        ]

    def finish_call(
        self,
        call_id: str,
        *,
        status: str,
        model: str | None = None,
        reasoning_effort: str | None = None,
        sandbox: str | None = None,
        cwd: str | None = None,
        thread_id: str | None = None,
        duration_ms: int = 0,
        token_usage: dict[str, int] | None = None,
        summary_preview: str = "",
        changed_files: list[dict[str, str]] | None = None,
        diff_stat: str = "",
        git_root: str | None = None,
        error: str | None = None,
        provider: str | None = None,
        provider_kind: str | None = None,
        project: str | None = None,
        session_key: str | None = None,
        tool_calls_count: int = 0,
    ) -> dict[str, Any]:
        now_dt = datetime.now().astimezone()
        with self._lock:
            active = self._active.pop(call_id, None) or {}
            record: dict[str, Any] = {
                "call_id": call_id,
                "job_id": active.get("job_id"),
                "timestamp": active.get("timestamp") or now_dt.isoformat(timespec="seconds"),
                "date": now_dt.strftime("%Y-%m-%d"),
                "tool": active.get("tool") or "codex_ask",
                "status": status,
                "provider": provider or active.get("provider") or "codex",
                "provider_kind": provider_kind or active.get("provider_kind") or "official",
                "project": project if project is not None else (active.get("project") or ""),
                "session_key": session_key if session_key is not None else active.get("session_key"),
                "model": model or active.get("model") or "unknown",
                "reasoning_effort": reasoning_effort or active.get("reasoning_effort") or "unknown",
                "sandbox": sandbox or active.get("sandbox") or "unknown",
                "cwd": cwd or active.get("cwd") or "",
                "thread_id": thread_id or active.get("thread_id"),
                "duration_ms": int(duration_ms),
                "token_usage": token_usage,
                "tool_calls_count": int(tool_calls_count or 0),
                "prompt_preview": active.get("prompt_preview") or "",
                "summary_preview": (summary_preview or "")[:600] if self.include_content else "",
                "steps": active.get("steps", [])[-self.HISTORY_STEPS:],
                "changed_files": list(changed_files or []),
                "diff_stat": (diff_stat or "")[:1500] if self.include_content else "",
                "error": error if self.include_content else None,
                "plan": active.get("plan", []),
                "plan_explanation": active.get("plan_explanation"),
                "git_branch": active.get("git_branch"),
                "git_snapshot_ref": active.get("git_snapshot_ref"),
                "git_root": git_root,
                "auth_audit": active.get("auth_audit"),
                "has_full_detail": False,
            }
            full_fields = {
                k: v for k, v in record.items()
                if k not in {"call_id", "steps", "plan", "plan_explanation", "has_full_detail"}
            }
            full_fields["diff_stat"] = diff_stat if self.include_content else ""
            try:
                record["has_full_detail"] = self.details.finish_call(
                    call_id, persist=self.enabled, **full_fields,
                    summary=summary_preview if self.include_content else "",
                )
            except OSError:
                pass
            record["changed_files_count"] = len(record["changed_files"])
            record["changed_files"] = record["changed_files"][:40]
            if record["error"]:
                record["error"] = record["error"][:400]
            self._append_record_locked(record)
        return record

    def _invalidate_cache_locked(self) -> None:
        self._cached_sig = None
        self._cached_records = []
        self._cached_stats_key = None
        self._cached_stats_payload = None

    def _append_record_locked(self, record: dict[str, Any]) -> None:
        if not self.enabled:
            return
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(record, ensure_ascii=False) + "\n")
            self._appends_since_trim += 1
            known_len = len(self._cached_records) + self._appends_since_trim if self._cached_sig is not None else 0
            if self._appends_since_trim >= 25 or known_len > self.TRIM_THRESHOLD:
                lines = self.path.read_text(encoding="utf-8", errors="ignore").splitlines()
                self._appends_since_trim = 0
                if len(lines) > self.TRIM_THRESHOLD:
                    trimmed = lines[-self.MAX_RECORDS :]
                    self.path.write_text("\n".join(trimmed) + "\n", encoding="utf-8")
            self._invalidate_cache_locked()
        except OSError:
            pass

    def _read_records_locked(self) -> list[dict[str, Any]]:
        try:
            info = self.path.stat()
        except OSError:
            self._invalidate_cache_locked()
            return []

        sig = (info.st_mtime_ns, info.st_size)
        if self._cached_sig == sig:
            return list(self._cached_records)

        records: list[dict[str, Any]] = []
        try:
            for line in self.path.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    item = json.loads(line)
                    if isinstance(item, dict):
                        records.append(item)
                except ValueError:
                    continue
        except OSError:
            return []

        self._cached_sig = sig
        self._cached_records = records
        return list(records)

    @staticmethod
    def _safe_int(val: Any) -> int:
        if isinstance(val, bool) or val is None:
            return 0
        if isinstance(val, float) and not math.isfinite(val):
            return 0
        try:
            num = int(val)
        except (TypeError, ValueError, OverflowError):
            return 0
        return max(0, min(num, 10**15))

    @classmethod
    def _sanitize_record(cls, raw: dict[str, Any]) -> dict[str, Any]:
        raw_tu = raw.get("token_usage")
        token_usage = None
        if isinstance(raw_tu, dict):
            token_usage = {
                "input_tokens": cls._safe_int(raw_tu.get("input_tokens") or raw_tu.get("inputTokens")),
                "cached_input_tokens": cls._safe_int(raw_tu.get("cached_input_tokens") or raw_tu.get("cachedInputTokens")),
                "output_tokens": cls._safe_int(raw_tu.get("output_tokens") or raw_tu.get("outputTokens")),
                "reasoning_output_tokens": cls._safe_int(raw_tu.get("reasoning_output_tokens") or raw_tu.get("reasoningOutputTokens")),
                "total_tokens": cls._safe_int(raw_tu.get("total_tokens") or raw_tu.get("totalTokens")),
            }
        raw_files = raw.get("changed_files")
        changed_files = (
            [
                {"path": str(f.get("path") or "")[:300], "status": str(f.get("status") or "M")[:32]}
                for f in raw_files[:40]
                if isinstance(f, dict) and f.get("path")
            ]
            if isinstance(raw_files, list)
            else []
        )
        raw_steps = raw.get("steps")
        steps = [
            {
                "id": str(s["id"])[:128] if isinstance(s.get("id"), str) else None,
                "kind": str(s.get("kind") or "step")[:64],
                "label": str(s.get("label") or s.get("kind") or "step")[:200],
                "status": str(s.get("status") or "done")[:32],
                "duration_ms": cls._safe_int(s.get("duration_ms")) if s.get("duration_ms") is not None else None,
                "ts": str(s.get("ts") or "")[:40],
            }
            for s in (raw_steps[:cls.HISTORY_STEPS] if isinstance(raw_steps, list) else [])
            if isinstance(s, dict)
        ]
        raw_plan = raw.get("plan")
        plan = [
            {"step": str(p.get("step") or "")[:200], "status": str(p.get("status") or "pending")[:32]}
            for p in (raw_plan[:60] if isinstance(raw_plan, list) else [])
            if isinstance(p, dict)
        ]
        files_count = max(
            len(raw_files) if isinstance(raw_files, list) else 0,
            cls._safe_int(raw.get("changed_files_count")),
        )
        return {
            "call_id": str(raw.get("call_id") or "")[:128],
            "job_id": raw.get("job_id")[:128] if isinstance(raw.get("job_id"), str) else None,
            "timestamp": str(raw.get("timestamp") or "")[:40],
            "date": str(raw.get("date") or "")[:16],
            "tool": str(raw.get("tool") or "codex_ask")[:64],
            "status": str(raw.get("status") or "unknown")[:32],
            "provider": str(raw.get("provider") or "codex")[:64],
            "provider_kind": str(raw.get("provider_kind") or "official")[:32],
            "project": str(raw.get("project") or "")[:120],
            "session_key": raw.get("session_key")[:120] if isinstance(raw.get("session_key"), str) else None,
            "model": str(raw.get("model") or "unknown")[:160],
            "reasoning_effort": str(raw.get("reasoning_effort") or "unknown")[:32],
            "sandbox": str(raw.get("sandbox") or "unknown")[:32],
            "cwd": str(raw.get("cwd") or "")[:300],
            "thread_id": raw.get("thread_id")[:128] if isinstance(raw.get("thread_id"), str) else None,
            "duration_ms": cls._safe_int(raw.get("duration_ms")),
            "token_usage": token_usage,
            "tool_calls_count": cls._safe_int(raw.get("tool_calls_count")),
            "prompt_preview": str(raw.get("prompt_preview") or "")[:400],
            "summary_preview": str(raw.get("summary_preview") or "")[:600],
            "steps": steps,
            "changed_files": changed_files,
            "changed_files_count": files_count,
            "diff_stat": str(raw.get("diff_stat") or "")[:1500],
            "error": str(raw["error"])[:400] if raw.get("error") is not None else None,
            "plan": plan,
            "plan_explanation": str(raw["plan_explanation"])[:400] if isinstance(raw.get("plan_explanation"), str) else None,
            "git_branch": raw.get("git_branch")[:120] if isinstance(raw.get("git_branch"), str) else None,
            "git_snapshot_ref": raw.get("git_snapshot_ref")[:120] if isinstance(raw.get("git_snapshot_ref"), str) else None,
            "git_root": raw.get("git_root")[:300] if isinstance(raw.get("git_root"), str) else None,
            "auth_audit": sanitize_auth_audit(raw.get("auth_audit"), include_content=True),
            "has_full_detail": bool(raw.get("has_full_detail")),
        }

    def get_snapshot(
        self,
        *,
        limit: int = 50,
        defaults: dict[str, Any] | None = None,
        quota: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        today = datetime.now().astimezone().date()
        today_str = today.isoformat()
        _safe_int = self._safe_int

        with self._lock:
            now_mono = time.monotonic()
            active_calls: list[dict[str, Any]] = []
            for entry in self._active.values():
                snap = dict(entry)
                snap["steps"] = [dict(step) for step in entry["steps"]]
                snap["plan"] = [dict(item) for item in entry["plan"]]
                started = snap.pop("started_mono", now_mono)
                last_act = snap.pop("last_activity_mono", started)
                snap["elapsed_ms"] = max(0, int((now_mono - started) * 1000))
                snap["_sort_key"] = (float(last_act), float(started))
                active_calls.append(snap)
            records = self._read_records_locked()
            sig = self._cached_sig
            cached_stats = (
                self._cached_stats_payload
                if self._cached_stats_key == (sig, today_str) and self._cached_stats_payload is not None
                else None
            )
            detail_ids = self.details.persisted_ids()

        active_calls.sort(key=lambda x: x.pop("_sort_key"), reverse=True)

        if cached_stats is not None:
            stats_payload = json.loads(json.dumps(cached_stats))
        else:
            daily_30: dict[str, dict[str, Any]] = {}
            for offset in range(29, -1, -1):
                day = today - timedelta(days=offset)
                day_str = day.isoformat()
                daily_30[day_str] = {
                    "date": day_str,
                    "label": day.strftime("%m-%d"),
                    "calls": 0,
                    "completed": 0,
                    "tokens": 0,
                    "input_tokens": 0,
                    "cached_input_tokens": 0,
                    "output_tokens": 0,
                    "failed": 0,
                    "duration_ms": 0,
                }
            total_calls = len(records)
            success_count = 0
            failed_count = 0
            cancelled_count = 0
            total_duration_ms = 0
            total_tokens = 0
            input_tokens = 0
            cached_input_tokens = 0
            output_tokens = 0
            reasoning_output_tokens = 0
            total_files_changed = 0
            total_tool_calls = 0
            model_buckets: dict[str, dict[str, Any]] = {}
            project_buckets: dict[str, dict[str, Any]] = {}
            provider_buckets: dict[str, dict[str, Any]] = {}
            tool_buckets: dict[str, dict[str, Any]] = {}
            durations: list[int] = []

            def _project_key(rec: dict[str, Any]) -> str:
                explicit = str(rec.get("project") or "").strip()
                if explicit:
                    return explicit
                raw_cwd = str(rec.get("cwd") or "").replace("\\", "/").rstrip("/")
                if not raw_cwd:
                    return ""
                base = raw_cwd.rsplit("/", 1)[-1]
                return "" if not base or base.startswith("codex-mcp-ask-") else base

            for rec in records:
                status = str(rec.get("status") or "")
                completed = status == "completed"
                is_failed = status == "failed"
                if completed:
                    success_count += 1
                elif status == "cancelled":
                    cancelled_count += 1
                elif is_failed:
                    failed_count += 1
                dur = _safe_int(rec.get("duration_ms"))
                total_duration_ms += dur
                durations.append(dur)
                raw_tu = rec.get("token_usage")
                tu = raw_tu if isinstance(raw_tu, dict) else {}
                t_tok = _safe_int(tu.get("total_tokens"))
                i_tok = _safe_int(tu.get("input_tokens"))
                c_tok = _safe_int(tu.get("cached_input_tokens"))
                o_tok = _safe_int(tu.get("output_tokens"))
                r_tok = _safe_int(tu.get("reasoning_output_tokens"))
                raw_files = rec.get("changed_files")
                files_list_len = len(raw_files) if isinstance(raw_files, list) else 0
                files_n = max(files_list_len, _safe_int(rec.get("changed_files_count")))
                tools_n = _safe_int(rec.get("tool_calls_count"))
                total_files_changed += files_n
                total_tool_calls += tools_n
                day_bucket = daily_30.get(str(rec.get("date") or ""))
                if day_bucket is not None:
                    day_bucket["calls"] += 1
                    day_bucket["completed"] += int(completed)
                    day_bucket["tokens"] += t_tok
                    day_bucket["input_tokens"] += i_tok
                    day_bucket["cached_input_tokens"] += c_tok
                    day_bucket["output_tokens"] += o_tok
                    day_bucket["failed"] += int(is_failed)
                    day_bucket["duration_ms"] += dur
                total_tokens += t_tok
                input_tokens += i_tok
                cached_input_tokens += c_tok
                output_tokens += o_tok
                reasoning_output_tokens += r_tok

                m_name = str(rec.get("model") or "unknown")[:160]
                prov = str(rec.get("provider") or "codex")[:64]
                prov_kind = str(rec.get("provider_kind") or "official")[:32]
                bucket = model_buckets.setdefault(
                    m_name,
                    {
                        "model": m_name,
                        "provider": prov,
                        "provider_kind": prov_kind,
                        "calls": 0,
                        "completed": 0,
                        "failed": 0,
                        "total_tokens": 0,
                        "input_tokens": 0,
                        "cached_input_tokens": 0,
                        "output_tokens": 0,
                        "reasoning_output_tokens": 0,
                        "total_duration_ms": 0,
                        "efforts": {},
                    },
                )
                bucket["calls"] += 1
                if completed:
                    bucket["completed"] += 1
                elif is_failed:
                    bucket["failed"] += 1
                bucket["total_tokens"] += t_tok
                bucket["input_tokens"] += i_tok
                bucket["cached_input_tokens"] += c_tok
                bucket["output_tokens"] += o_tok
                bucket["reasoning_output_tokens"] += r_tok
                bucket["total_duration_ms"] += dur
                eff = str(rec.get("reasoning_effort") or "unknown")[:32]
                bucket["efforts"][eff] = bucket["efforts"].get(eff, 0) + 1

                proj_name = _project_key(rec)[:120]
                p_bucket = project_buckets.setdefault(
                    proj_name,
                    {
                        "project": proj_name,
                        "calls": 0,
                        "completed": 0,
                        "failed": 0,
                        "total_tokens": 0,
                        "cached_input_tokens": 0,
                        "total_duration_ms": 0,
                        "files_changed_count": 0,
                        "last_used": "",
                    },
                )
                p_bucket["calls"] += 1
                if completed:
                    p_bucket["completed"] += 1
                elif is_failed:
                    p_bucket["failed"] += 1
                p_bucket["total_tokens"] += t_tok
                p_bucket["cached_input_tokens"] += c_tok
                p_bucket["total_duration_ms"] += dur
                p_bucket["files_changed_count"] += files_n
                ts_str = str(rec.get("timestamp") or "")
                if ts_str > p_bucket["last_used"]:
                    p_bucket["last_used"] = ts_str

                prov_key = f"{prov_kind}:{prov}"
                pr_bucket = provider_buckets.setdefault(
                    prov_key,
                    {
                        "provider": prov,
                        "provider_kind": prov_kind,
                        "calls": 0,
                        "completed": 0,
                        "failed": 0,
                        "total_tokens": 0,
                        "cached_input_tokens": 0,
                    },
                )
                pr_bucket["calls"] += 1
                if completed:
                    pr_bucket["completed"] += 1
                elif is_failed:
                    pr_bucket["failed"] += 1
                pr_bucket["total_tokens"] += t_tok
                pr_bucket["cached_input_tokens"] += c_tok

                t_name = str(rec.get("tool") or "codex_ask")[:64]
                t_bucket = tool_buckets.setdefault(
                    t_name,
                    {
                        "tool": t_name,
                        "calls": 0,
                        "completed": 0,
                        "failed": 0,
                        "total_tokens": 0,
                        "files_changed_count": 0,
                    },
                )
                t_bucket["calls"] += 1
                if completed:
                    t_bucket["completed"] += 1
                elif is_failed:
                    t_bucket["failed"] += 1
                t_bucket["total_tokens"] += t_tok
                t_bucket["files_changed_count"] += files_n

            sorted_models = sorted(model_buckets.values(), key=lambda b: (b["calls"], b["total_tokens"]), reverse=True)
            if len(sorted_models) > 24:
                head_models = sorted_models[:23]
                other = {
                    "model": f"other ({len(sorted_models) - 23} models)",
                    "provider": "",
                    "provider_kind": "",
                    "is_other": True,
                    "calls": 0,
                    "completed": 0,
                    "failed": 0,
                    "total_tokens": 0,
                    "input_tokens": 0,
                    "cached_input_tokens": 0,
                    "output_tokens": 0,
                    "reasoning_output_tokens": 0,
                    "total_duration_ms": 0,
                    "efforts": {},
                }
                for m in sorted_models[23:]:
                    for k in ("calls", "completed", "failed", "total_tokens", "input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens", "total_duration_ms"):
                        other[k] += m[k]
                by_model = [*head_models, other]
            else:
                by_model = sorted_models
            for b in by_model:
                b["avg_duration_ms"] = int(b["total_duration_ms"] / b["calls"]) if b["calls"] else 0
                b["cache_hit_rate"] = round((b["cached_input_tokens"] / b["input_tokens"]) * 100, 1) if b["input_tokens"] > 0 else 0.0

            by_project = sorted(project_buckets.values(), key=lambda b: (b["total_tokens"], b["calls"]), reverse=True)[:16]
            by_provider = sorted(provider_buckets.values(), key=lambda b: (b["total_tokens"], b["calls"]), reverse=True)[:12]
            by_tool = sorted(tool_buckets.values(), key=lambda b: (b["calls"], b["total_tokens"]), reverse=True)[:8]

            daily_30_list = list(daily_30.values())
            daily_7_list = [
                {
                    "date": d["date"],
                    "label": d["label"],
                    "calls": d["calls"],
                    "tokens": d["tokens"],
                    "failed": d["failed"],
                }
                for d in daily_30_list[-7:]
            ]

            recent_health = [
                {
                    "call_id": str(rec.get("call_id") or "")[:128],
                    "status": str(rec.get("status") or "unknown")[:32],
                    "model": str(rec.get("model") or "unknown")[:120],
                    "tool": str(rec.get("tool") or "codex_ask")[:64],
                    "duration_ms": _safe_int(rec.get("duration_ms")),
                    "tokens": _safe_int((rec.get("token_usage") or {}).get("total_tokens")) if isinstance(rec.get("token_usage"), dict) else 0,
                    "ts": str(rec.get("timestamp") or "")[:40],
                }
                for rec in records[-32:]
            ]

            cache_hit_rate = round((cached_input_tokens / input_tokens) * 100, 1) if input_tokens > 0 else 0.0
            avg_duration_ms = int(total_duration_ms / total_calls) if total_calls else 0
            p95_duration_ms = sorted(durations)[math.ceil(0.95 * total_calls) - 1] if durations else 0

            stats_payload = {
                "today_calls": daily_30[today_str]["calls"],
                "today_tokens": daily_30[today_str]["tokens"],
                "today_failed": daily_30[today_str]["failed"],
                "total_calls": total_calls,
                "success_count": success_count,
                "failed_count": failed_count,
                "cancelled_count": cancelled_count,
                "total_duration_ms": total_duration_ms,
                "avg_duration_ms": avg_duration_ms,
                "p95_duration_ms": p95_duration_ms,
                "total_files_changed": total_files_changed,
                "total_tool_calls": total_tool_calls,
                "daily_7d": daily_7_list,
                "daily_30d": daily_30_list,
                "total_tokens": total_tokens,
                "input_tokens": input_tokens,
                "cached_input_tokens": cached_input_tokens,
                "output_tokens": output_tokens,
                "reasoning_output_tokens": reasoning_output_tokens,
                "cache_hit_rate": cache_hit_rate,
                "by_model": by_model,
                "by_project": by_project,
                "by_provider": by_provider,
                "by_tool": by_tool,
                "recent_health": recent_health,
            }
            with self._lock:
                if self._cached_sig == sig:
                    self._cached_stats_key = (sig, today_str)
                    self._cached_stats_payload = json.loads(json.dumps(stats_payload))

        stats_payload["details_count"] = len(detail_ids)

        def size(value: Any) -> int:
            return len(json.dumps(value, ensure_ascii=False).encode("utf-8"))

        raw_defaults = defaults or {}
        defaults_payload = {
            "default_model": str(raw_defaults["default_model"])[:160] if raw_defaults.get("default_model") is not None else None,
            "default_reasoning_effort": str(raw_defaults["default_reasoning_effort"])[:32] if raw_defaults.get("default_reasoning_effort") is not None else None,
            "codex_exe": str(raw_defaults["codex_exe"])[:300] if raw_defaults.get("codex_exe") is not None else None,
        } if raw_defaults else {}
        quota_payload = quota
        envelope: dict[str, Any] = {
            "active_calls": [],
            "stats": stats_payload,
            "history": [],
            "defaults": defaults_payload,
        }
        if quota_payload is not None:
            envelope["quota"] = quota_payload

        # Enforce hard ceiling on stats + defaults + quota so history always retains room.
        max_fixed = max(4096, self.SNAPSHOT_BYTES - 16 * 1024)
        if size(envelope) > max_fixed:
            stats_payload["truncated"] = True
            for trim_key, trim_limit in (
                ("recent_health", 12),
                ("by_project", 8),
                ("by_model", 10),
                ("by_provider", 6),
                ("daily_30d", 14),
            ):
                if size(envelope) <= max_fixed:
                    break
                if isinstance(stats_payload.get(trim_key), list):
                    stats_payload[trim_key] = stats_payload[trim_key][-trim_limit:] if trim_key in {"recent_health", "daily_30d"} else stats_payload[trim_key][:trim_limit]
            if size(envelope) > max_fixed and "quota" in envelope:
                envelope.pop("quota", None)
                quota_payload = None
            if size(envelope) > max_fixed:
                for drop_key in ("recent_health", "by_project", "by_provider", "by_tool", "by_model"):
                    stats_payload[drop_key] = []
                    if size(envelope) <= max_fixed:
                        break

        fixed_overhead = size(envelope)
        history_reserve = min(64 * 1024, max(0, self.SNAPSHOT_BYTES - fixed_overhead) // 2)
        active_budget = max(0, self.SNAPSHOT_BYTES - fixed_overhead - history_reserve)
        while size(active_calls) > active_budget:
            candidates = [item for item in active_calls if item["steps"] or item["plan"]]
            if not candidates:
                break
            largest = max(candidates, key=size)
            del largest["steps"][:(len(largest["steps"]) + 1) // 2]
            del largest["plan"][len(largest["plan"]) // 2:]
        while size(active_calls) > active_budget and active_calls:
            stats_payload["truncated"] = True
            active_calls.pop()

        history: list[dict[str, Any]] = []
        remaining = max(0, self.SNAPSHOT_BYTES - fixed_overhead - size(active_calls))
        window_records = list(reversed(records[-max(1, min(int(limit), 200)) :]))
        for record in window_records:
            item = self._sanitize_record(record)
            item["has_full_detail"] = bool(item.get("has_full_detail") and item.get("call_id") in detail_ids)
            if not self.include_content:
                self._hide_content(item)
            item_size = size(item) + 2
            if item_size > remaining:
                stats_payload["truncated"] = True
                if not history:
                    compact_item = {
                        "call_id": item["call_id"][:128],
                        "timestamp": item["timestamp"][:40],
                        "date": item["date"][:16],
                        "tool": item["tool"][:64],
                        "status": item["status"][:32],
                        "provider": item["provider"][:64],
                        "provider_kind": item["provider_kind"][:32],
                        "project": item["project"][:80],
                        "session_key": item["session_key"][:80] if item["session_key"] else None,
                        "model": item["model"][:120],
                        "reasoning_effort": item["reasoning_effort"][:32],
                        "sandbox": item["sandbox"][:32],
                        "cwd": item["cwd"][:200],
                        "thread_id": item["thread_id"][:128] if item["thread_id"] else None,
                        "duration_ms": item["duration_ms"],
                        "token_usage": item["token_usage"],
                        "tool_calls_count": item["tool_calls_count"],
                        "prompt_preview": item["prompt_preview"][:120],
                        "summary_preview": "",
                        "steps": [],
                        "changed_files": [
                            {"path": f["path"][:120], "status": f["status"][:16]}
                            for f in item["changed_files"][:5]
                        ],
                        "changed_files_count": item["changed_files_count"],
                        "plan": [],
                        "git_branch": item["git_branch"][:80] if item["git_branch"] else None,
                        "git_snapshot_ref": item["git_snapshot_ref"][:80] if item["git_snapshot_ref"] else None,
                        "git_root": item["git_root"][:200] if item["git_root"] else None,
                        "has_full_detail": item["has_full_detail"],
                    }
                    compact_size = size(compact_item) + 2
                    if compact_size <= remaining:
                        remaining -= compact_size
                        history.append(compact_item)
                break
            remaining -= item_size
            history.append(item)

        envelope["active_calls"] = active_calls
        envelope["history"] = history
        # Final hard guarantee on full serialized envelope.
        while size(envelope) > self.SNAPSHOT_BYTES:
            stats_payload["truncated"] = True
            if len(history) > 1:
                history.pop()
            elif active_calls:
                active_calls.pop()
            elif "quota" in envelope:
                envelope.pop("quota", None)
            elif history:
                history.pop()
            elif defaults_payload:
                defaults_payload.clear()
            else:
                break
        return envelope

    def clear(self) -> dict[str, Any]:
        errors: list[str] = []
        history_cleared = True
        details_cleared = True
        with self._lock:
            if self.path.is_file():
                try:
                    self.path.write_text("", encoding="utf-8")
                except OSError as exc:
                    history_cleared = False
                    errors.append(f"history: {exc}")
            self._invalidate_cache_locked()
            # Keep history and details paired: only remove persisted details once history truncation succeeded.
            if history_cleared:
                try:
                    self.details.clear()
                except OSError as exc:
                    details_cleared = False
                    errors.append(f"details: {exc}")
            else:
                details_cleared = False
        if errors:
            raise RuntimeError(f"Failed to clear telemetry ({'; '.join(errors)})")
        return {"cleared": True, "history_cleared": history_cleared, "details_cleared": details_cleared}
