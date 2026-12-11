"""Full call details, held live in memory and loaded from disk by call ID."""

from __future__ import annotations

from collections.abc import Callable
from copy import deepcopy
import json
from pathlib import Path
import re
import tempfile
import threading
from typing import Any


_CALL_ID = re.compile(r"[A-Za-z0-9_-]{1,128}", re.ASCII)
_WINDOWS_DEVICE = re.compile(r"(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])", re.IGNORECASE)


class CallDetailStore:
    """Serialize updates and atomic persistence for complete call details."""

    def __init__(self, dir_path: Path, retention_getter: Callable[[], int]) -> None:
        self.dir_path = dir_path
        self._retention_getter = retention_getter
        self._lock = threading.Lock()
        self._active: dict[str, dict[str, Any]] = {}
        self._cached_dir_sig: int | None = None
        self._cached_persisted_ids: set[str] | None = None

    def _path(self, call_id: str) -> Path:
        if not isinstance(call_id, str) or not _CALL_ID.fullmatch(call_id) or _WINDOWS_DEVICE.fullmatch(call_id):
            raise ValueError("Invalid call_id.")
        return self.dir_path / f"{call_id}.json"

    def start_call(
        self,
        call_id: str,
        *,
        prompt: str,
        include_content: bool = True,
        auth_audit: dict[str, Any] | None = None,
        **fields: Any,
    ) -> None:
        self._path(call_id)
        with self._lock:
            self._active[call_id] = {
                **fields, "call_id": call_id, "prompt": prompt if include_content else "",
                "auth_audit": deepcopy(auth_audit) if isinstance(auth_audit, dict) else fields.get("auth_audit"),
                "steps": {}, "plan": [], "plan_explanation": None,
                "summary": "", "changed_files": [], "diff_stat": "",
                "git_branch": fields.get("git_branch"), "git_snapshot_ref": fields.get("git_snapshot_ref"),
                "token_usage": None, "error": None,
            }

    def update_call(self, call_id: str, **fields: Any) -> None:
        with self._lock:
            if call_id in self._active:
                self._active[call_id].update(fields)

    def upsert_step(self, call_id: str, step: dict[str, Any]) -> bool:
        with self._lock:
            entry = self._active.get(call_id)
            if entry is None:
                return False
            steps = entry["steps"]
            step_id = step["id"]
            previous = steps.get(step_id)
            steps[step_id] = {**step, "ts": previous["ts"]} if previous else step
            return previous is None

    @staticmethod
    def _snapshot(entry: dict[str, Any]) -> dict[str, Any]:
        return deepcopy({**entry, "steps": list(entry["steps"].values())})

    def _write_locked(self, path: Path, entry: dict[str, Any]) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w", encoding="utf-8", dir=path.parent, suffix=".tmp", delete=False,
            ) as stream:
                temporary = Path(stream.name)
                json.dump(self._snapshot(entry), stream, ensure_ascii=True, separators=(",", ":"))
            temporary.replace(path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)

    def _prune_locked(self) -> None:
        files = []
        for path in self.dir_path.glob("*.json"):
            try:
                if _CALL_ID.fullmatch(path.stem) and path.is_file() and not path.is_symlink():
                    files.append((path.stat().st_mtime_ns, path))
            except OSError:
                continue
        files.sort(reverse=True)
        for _, path in files[max(1, self._retention_getter()):]:
            try:
                path.unlink(missing_ok=True)
            except OSError:
                continue

    def save_call(self, call_id: str) -> bool:
        path = self._path(call_id)
        with self._lock:
            entry = self._active.get(call_id)
            if entry is None:
                return False
            self._write_locked(path, entry)
            self._prune_locked()
            self._cached_dir_sig = None
            return True

    def finish_call(self, call_id: str, *, persist: bool = True, **fields: Any) -> bool:
        path = self._path(call_id)
        with self._lock:
            entry = self._active.pop(call_id, None)
            if entry is None or not persist:
                return False
            entry.update(fields)
            self._write_locked(path, entry)
            self._prune_locked()
            self._cached_dir_sig = None
            return True

    def get_detail(self, call_id: str) -> dict[str, Any] | None:
        path = self._path(call_id)
        with self._lock:
            if call_id in self._active:
                return self._snapshot(self._active[call_id])
            try:
                if path.is_symlink():
                    return None
                detail = json.loads(path.read_text(encoding="utf-8"))
                return detail if isinstance(detail, dict) else None
            except (OSError, ValueError):
                return None

    def persisted_ids(self) -> set[str]:
        with self._lock:
            try:
                sig = self.dir_path.stat().st_mtime_ns
            except OSError:
                self._cached_dir_sig = None
                self._cached_persisted_ids = set()
                return set()
            if self._cached_dir_sig == sig and self._cached_persisted_ids is not None:
                return set(self._cached_persisted_ids)
            ids = {path.stem for path in self.dir_path.glob("*.json") if path.is_file() and not path.is_symlink()}
            self._cached_dir_sig = sig
            self._cached_persisted_ids = ids
            return set(ids)

    def clear(self) -> None:
        with self._lock:
            self._cached_dir_sig = None
            self._cached_persisted_ids = None
            for path in self.dir_path.glob("*.json"):
                if _CALL_ID.fullmatch(path.stem) and path.is_file() and not path.is_symlink():
                    path.unlink(missing_ok=True)
