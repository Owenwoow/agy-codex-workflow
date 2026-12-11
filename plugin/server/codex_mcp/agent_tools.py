"""Zero-dependency local workspace tools for OpenAI-compatible third-party/relay agents."""

from __future__ import annotations

from collections.abc import Callable
import fnmatch
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import threading
import time
from typing import Any

SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", ".mypy_cache", ".pytest_cache"}
DEFAULT_SKIP_TOP = SKIP_DIRS | {"dist"}
MAX_READ_LINES = 400
MAX_READ_BYTES = 32_768
MAX_CMD_STDOUT = 12_288
MAX_CMD_STDERR = 8_192

_READ_TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "list_dir",
            "description": "List files and subdirectories inside the workspace directory.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative path inside the workspace (default '.').",
                    },
                    "max_entries": {
                        "type": "integer",
                        "description": "Maximum entries to return (default 120).",
                    },
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Read UTF-8 text lines from a workspace file with line numbers.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative file path inside the workspace.",
                    },
                    "start_line": {
                        "type": "integer",
                        "description": "1-based start line number (default 1).",
                    },
                    "end_line": {
                        "type": "integer",
                        "description": "1-based inclusive end line number (optional, max 400 lines per call).",
                    },
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_files",
            "description": "Search text or regex pattern across UTF-8 workspace files.",
            "parameters": {
                "type": "object",
                "properties": {
                    "pattern": {
                        "type": "string",
                        "description": "Regex or literal substring to search for.",
                    },
                    "path": {
                        "type": "string",
                        "description": "Relative directory or file path inside the workspace (default '.').",
                    },
                    "glob": {
                        "type": "string",
                        "description": "Optional filename/path glob filter (e.g. '*.py').",
                    },
                    "max_results": {
                        "type": "integer",
                        "description": "Maximum matching lines to return (default 60).",
                    },
                },
                "required": ["pattern"],
            },
        },
    },
]

_WRITE_TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "Create or overwrite a UTF-8 file inside the workspace.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative file path inside the workspace.",
                    },
                    "content": {
                        "type": "string",
                        "description": "Full UTF-8 text content to write.",
                    },
                },
                "required": ["path", "content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "edit_file",
            "description": "Replace exact matching text in an existing UTF-8 workspace file.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative file path inside the workspace.",
                    },
                    "old_text": {
                        "type": "string",
                        "description": "Exact existing text to replace.",
                    },
                    "new_text": {
                        "type": "string",
                        "description": "Replacement text.",
                    },
                    "replace_all": {
                        "type": "boolean",
                        "description": "Replace all occurrences instead of requiring a unique match (default false).",
                    },
                },
                "required": ["path", "old_text", "new_text"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_file",
            "description": "Delete a single existing file inside the workspace (cannot delete directories or .git internals).",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative file path inside the workspace.",
                    },
                },
                "required": ["path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_command",
            "description": "Run a shell command inside the workspace root (non-interactive, captured stdout/stderr).",
            "parameters": {
                "type": "object",
                "properties": {
                    "command": {
                        "type": "string",
                        "description": "Shell command to execute.",
                    },
                    "timeout_sec": {
                        "type": "integer",
                        "description": "Command timeout in seconds (1-300, default 60).",
                    },
                },
                "required": ["command"],
            },
        },
    },
]


def get_tool_schemas(sandbox: str, *, allow_run_command: bool = True) -> list[dict[str, Any]]:
    """Return OpenAI-compatible tool definitions allowed for the given sandbox."""
    if sandbox == "workspace-write":
        write_tools = [
            t for t in _WRITE_TOOL_SCHEMAS
            if allow_run_command or (t.get("function") or {}).get("name") != "run_command"
        ]
        return [*_READ_TOOL_SCHEMAS, *write_tools]
    return list(_READ_TOOL_SCHEMAS)


def build_agent_system_prompt(cwd: str, sandbox: str, *, allow_run_command: bool = True) -> str:
    """Build a concise system prompt describing workspace boundaries and tools."""
    if sandbox == "workspace-write":
        tools_line = (
            "Available tools: list_dir, read_file, search_files, write_file, edit_file, delete_file, run_command."
            if allow_run_command
            else "Available tools: list_dir, read_file, search_files, write_file, edit_file, delete_file (shell run_command is disabled)."
        )
        verify_rule = (
            "- Run relevant tests or checks via run_command after making edits, then report a concise factual summary."
            if allow_run_command
            else "- Summarize your file edits clearly; note that verification commands were not run because shell execution is disabled."
        )
        return (
            f"You are an autonomous coding agent operating in workspace: {cwd}\n"
            "Sandbox mode: workspace-write.\n"
            f"{tools_line}\n"
            "Rules:\n"
            "- All file paths must stay inside the workspace root; never touch .git/ internals.\n"
            "- Inspect relevant files with list_dir / read_file / search_files before editing.\n"
            "- Prefer surgical edit_file changes over rewriting whole files when possible.\n"
            f"{verify_rule}"
        )
    return (
        f"You are a read-only code analysis assistant operating in workspace: {cwd}\n"
        "Sandbox mode: read-only.\n"
        "Available tools: list_dir, read_file, search_files.\n"
        "Rules:\n"
        "- All file paths must stay inside the workspace root.\n"
        "- Inspect actual files directly with tools before citing symbols, paths, or behavior.\n"
        "- Never claim edits were written; summarize findings concisely with exact file references."
    )


def _resolve_workspace_path(root: Path, raw_path: str) -> Path:
    resolved_root = root.resolve()
    rel = (raw_path or ".").strip() or "."
    candidate = Path(rel)
    target = (candidate if candidate.is_absolute() else (resolved_root / candidate)).resolve()
    if not target.is_relative_to(resolved_root):
        raise PermissionError(f"Path escapes workspace root: {raw_path}")
    return target


def _ensure_not_git_internal(root: Path, target: Path) -> None:
    rel_parts = target.resolve().relative_to(root.resolve()).parts
    if ".git" in rel_parts:
        raise PermissionError("Modifying .git internals is not allowed.")


def _rel_display(root: Path, target: Path) -> str:
    try:
        rel = target.resolve().relative_to(root.resolve())
        text = rel.as_posix()
        return text if text else "."
    except ValueError:
        return str(target)


def _is_binary_file(path: Path) -> bool:
    with path.open("rb") as fh:
        sample = fh.read(4096)
    return b"\x00" in sample


def _list_dir(root: Path, path: str = ".", max_entries: int = 120) -> str:
    target = _resolve_workspace_path(root, path)
    if not target.is_dir():
        raise FileNotFoundError(f"Directory does not exist: {path}")
    limit = max(1, min(int(max_entries or 120), 500))
    explicit_target = path.strip() not in {"", "."}
    entries: list[str] = []
    children = sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
    truncated = False
    for child in children:
        if not explicit_target and child.is_dir() and child.name in DEFAULT_SKIP_TOP:
            continue
        if len(entries) >= limit:
            truncated = True
            break
        entries.append(f"{child.name}/" if child.is_dir() else child.name)
    return json.dumps(
        {
            "path": _rel_display(root, target),
            "entries": entries,
            "count": len(entries),
            "truncated": truncated,
        },
        ensure_ascii=False,
    )


def _read_file(
    root: Path,
    path: str,
    start_line: int = 1,
    end_line: int | None = None,
) -> str:
    if not isinstance(path, str) or not path.strip():
        raise ValueError("path is required")
    target = _resolve_workspace_path(root, path)
    if not target.is_file():
        raise FileNotFoundError(f"File does not exist: {path}")
    if _is_binary_file(target):
        raise ValueError(f"Refusing to read binary file: {path}")
    raw_lines = target.read_text(encoding="utf-8", errors="replace").splitlines()
    total_lines = len(raw_lines)
    start = max(1, int(start_line or 1))
    requested_end = int(end_line) if end_line is not None else (start + MAX_READ_LINES - 1)
    effective_end = min(total_lines, requested_end, start + MAX_READ_LINES - 1)
    numbered: list[str] = []
    byte_count = 0
    truncated_by_bytes = False
    for idx in range(start, effective_end + 1):
        line_str = f"{idx}: {raw_lines[idx - 1]}"
        encoded_len = len(line_str.encode("utf-8", errors="replace")) + 1
        if numbered and (byte_count + encoded_len) > MAX_READ_BYTES:
            truncated_by_bytes = True
            break
        numbered.append(line_str)
        byte_count += encoded_len
    actual_end = start + len(numbered) - 1 if numbered else start - 1
    header = (
        f"File: {_rel_display(root, target)} "
        f"(lines {start}-{actual_end} of {total_lines}"
        f"{', truncated' if truncated_by_bytes or actual_end < min(total_lines, requested_end) else ''})"
    )
    return header + "\n" + "\n".join(numbered)


def _search_files(
    root: Path,
    pattern: str,
    path: str = ".",
    glob: str | None = None,
    max_results: int = 60,
) -> str:
    if not isinstance(pattern, str) or not pattern:
        raise ValueError("pattern is required")
    target = _resolve_workspace_path(root, path)
    if not target.exists():
        raise FileNotFoundError(f"Path does not exist: {path}")
    limit = max(1, min(int(max_results or 60), 200))
    try:
        regex = re.compile(pattern)
    except re.error:
        regex = re.compile(re.escape(pattern))

    matches: list[str] = []
    truncated = False

    def _scan_file(file_path: Path) -> None:
        nonlocal truncated
        if truncated:
            return
        rel = _rel_display(root, file_path)
        if glob and not (fnmatch.fnmatch(file_path.name, glob) or fnmatch.fnmatch(rel, glob)):
            return
        try:
            if _is_binary_file(file_path):
                return
            text = file_path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            return
        for line_no, line in enumerate(text.splitlines(), 1):
            if regex.search(line):
                matches.append(f"{rel}:{line_no}: {line[:300]}")
                if len(matches) >= limit:
                    truncated = True
                    return

    if target.is_file():
        _scan_file(target)
    else:
        for dirpath, dirnames, filenames in os.walk(target):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
            for fname in sorted(filenames):
                _scan_file(Path(dirpath) / fname)
                if truncated:
                    break
            if truncated:
                break

    return json.dumps(
        {
            "pattern": pattern,
            "matches": matches,
            "count": len(matches),
            "truncated": truncated,
        },
        ensure_ascii=False,
    )


def _write_file(root: Path, path: str, content: str) -> str:
    if not isinstance(path, str) or not path.strip():
        raise ValueError("path is required")
    if not isinstance(content, str):
        raise ValueError("content must be a string")
    target = _resolve_workspace_path(root, path)
    _ensure_not_git_internal(root, target)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return json.dumps(
        {
            "ok": True,
            "path": _rel_display(root, target),
            "bytes": len(content.encode("utf-8")),
            "lines": len(content.splitlines()),
        },
        ensure_ascii=False,
    )


def _edit_file(
    root: Path,
    path: str,
    old_text: str,
    new_text: str,
    replace_all: bool = False,
) -> str:
    if not isinstance(path, str) or not path.strip():
        raise ValueError("path is required")
    if not isinstance(old_text, str) or not old_text:
        raise ValueError("old_text must be a non-empty string")
    if not isinstance(new_text, str):
        raise ValueError("new_text must be a string")
    target = _resolve_workspace_path(root, path)
    _ensure_not_git_internal(root, target)
    if not target.is_file():
        raise FileNotFoundError(f"File does not exist: {path}")
    with target.open("r", encoding="utf-8", errors="replace", newline="") as fh:
        original = fh.read()
    has_crlf = "\r\n" in original
    count = original.count(old_text)
    if count == 1 or (count > 1 and replace_all):
        effective_new = (
            new_text.replace("\r\n", "\n").replace("\n", "\r\n")
            if has_crlf and "\n" in new_text
            else new_text
        )
        updated = original.replace(old_text, effective_new) if replace_all else original.replace(old_text, effective_new, 1)
        replacements = count if replace_all else 1
    elif count > 1:
        raise ValueError(
            f"old_text matched {count} times in {_rel_display(root, target)}; "
            "provide more surrounding context or pass replace_all=true"
        )
    else:
        norm_orig = original.replace("\r\n", "\n")
        norm_old = old_text.replace("\r\n", "\n")
        norm_count = norm_orig.count(norm_old)
        if norm_count == 0:
            raise ValueError(f"old_text was not found in {_rel_display(root, target)}")
        if not replace_all and norm_count > 1:
            raise ValueError(
                f"old_text matched {norm_count} times in {_rel_display(root, target)}; "
                "provide more surrounding context or pass replace_all=true"
            )
        norm_new = new_text.replace("\r\n", "\n")
        updated_norm = (
            norm_orig.replace(norm_old, norm_new)
            if replace_all
            else norm_orig.replace(norm_old, norm_new, 1)
        )
        updated = updated_norm.replace("\n", "\r\n") if has_crlf else updated_norm
        replacements = norm_count if replace_all else 1
    with target.open("w", encoding="utf-8", newline="") as fh:
        fh.write(updated)
    return json.dumps(
        {
            "ok": True,
            "path": _rel_display(root, target),
            "replacements": replacements,
        },
        ensure_ascii=False,
    )


def _delete_file(root: Path, path: str) -> str:
    if not isinstance(path, str) or not path.strip():
        raise ValueError("path is required")
    target = _resolve_workspace_path(root, path)
    _ensure_not_git_internal(root, target)
    if target.is_dir():
        raise PermissionError(f"Cannot delete directory: {path}")
    if not target.exists():
        raise FileNotFoundError(f"File does not exist: {path}")
    target.unlink()
    return json.dumps({"ok": True, "path": _rel_display(root, target), "deleted": True}, ensure_ascii=False)


_DANGEROUS_COMMAND_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\brm\s+-[^\s]*r[^\s]*\s+(/|~|\$HOME\b|/Users\b|/home\b|C:\\|C:/)", re.I), "recursive delete outside workspace"),
    (re.compile(r"\bdel\s+.*(/[sq]|/[qs]).*[a-z]:\\", re.I), "recursive drive-root delete"),
    (re.compile(r"\b(format|mkfs(?:\.\w+)?|diskpart)\b", re.I), "disk format/partition command"),
    (re.compile(r"\b(shutdown|reboot|halt|poweroff)\b", re.I), "system power command"),
    (re.compile(r"\bgit\s+push\b[^\n]*(?:--force(?:-with-lease)?|\s-f(?:\s|$))", re.I), "force git push"),
    (re.compile(r"\b(curl|wget)\b[^\n|]*\|\s*(sh|bash|zsh|pwsh|powershell)\b", re.I), "remote script pipe execution"),
    (re.compile(r"\b(Invoke-Expression|iex)\s*[\(\s]", re.I), "dynamic PowerShell Invoke-Expression"),
]


def _check_command_safety(command: str) -> str | None:
    for pattern, reason in _DANGEROUS_COMMAND_PATTERNS:
        if pattern.search(command):
            return reason
    return None


def _terminate_windows_descendants(pid: int) -> None:
    """Terminate descendants of our shell when taskkill is unavailable."""
    import ctypes
    from ctypes import wintypes

    class ProcessEntry(ctypes.Structure):
        _fields_ = [
            ("size", wintypes.DWORD), ("usage", wintypes.DWORD), ("pid", wintypes.DWORD),
            ("default_heap", ctypes.c_size_t), ("module", wintypes.DWORD),
            ("threads", wintypes.DWORD), ("parent_pid", wintypes.DWORD),
            ("base_priority", wintypes.LONG), ("flags", wintypes.DWORD),
            ("exe", wintypes.WCHAR * 260),
        ]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateToolhelp32Snapshot.argtypes = (wintypes.DWORD, wintypes.DWORD)
    kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    kernel.Process32FirstW.argtypes = kernel.Process32NextW.argtypes = (wintypes.HANDLE, ctypes.POINTER(ProcessEntry))
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.TerminateProcess.argtypes = (wintypes.HANDLE, wintypes.UINT)
    kernel.GetProcessTimes.argtypes = (wintypes.HANDLE, *([ctypes.POINTER(wintypes.FILETIME)] * 4))
    kernel.GetSystemTimeAsFileTime.argtypes = (ctypes.POINTER(wintypes.FILETIME),)
    kernel.GetSystemTimeAsFileTime.restype = None

    def filetime(value: wintypes.FILETIME) -> int:
        return (value.dwHighDateTime << 32) | value.dwLowDateTime

    def creation_time(handle: int) -> int | None:
        values = [wintypes.FILETIME() for _ in range(4)]
        if kernel.GetProcessTimes(handle, *(ctypes.byref(value) for value in values)):
            return filetime(values[0])
        return None

    query_access = 0x1000  # PROCESS_QUERY_LIMITED_INFORMATION
    shell = kernel.OpenProcess(query_access, False, pid)
    if not shell:
        return
    try:
        shell_created = creation_time(shell)
    finally:
        kernel.CloseHandle(shell)
    if shell_created is None:
        return

    captured_at = wintypes.FILETIME()
    kernel.GetSystemTimeAsFileTime(ctypes.byref(captured_at))
    snapshot = kernel.CreateToolhelp32Snapshot(0x00000002, 0)  # TH32CS_SNAPPROCESS
    if snapshot == ctypes.c_void_p(-1).value:
        return
    children: dict[int, list[int]] = {}
    try:
        entry = ProcessEntry(size=ctypes.sizeof(ProcessEntry))
        found = kernel.Process32FirstW(snapshot, ctypes.byref(entry))
        while found:
            children.setdefault(entry.parent_pid, []).append(entry.pid)
            found = kernel.Process32NextW(snapshot, ctypes.byref(entry))
    finally:
        kernel.CloseHandle(snapshot)

    descendants = [pid]
    seen = {pid}
    for parent in descendants:
        for child in children.get(parent, []):
            if child not in seen:
                seen.add(child)
                descendants.append(child)
    captured_time = filetime(captured_at)
    terminate_access = 0x0001  # PROCESS_TERMINATE
    for child in reversed(descendants[1:]):
        if handle := kernel.OpenProcess(query_access | terminate_access, False, child):
            try:
                created = creation_time(handle)
                if created is not None and shell_created <= created <= captured_time:
                    kernel.TerminateProcess(handle, 1)
            finally:
                kernel.CloseHandle(handle)


def _terminate_process_tree(proc: subprocess.Popen[str]) -> None:
    try:
        if proc.poll() is not None:
            return
        if os.name == "nt":
            try:
                subprocess.run(
                    ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=5,
                    check=True,
                )
            except (OSError, subprocess.SubprocessError):
                try:
                    if proc.poll() is None:
                        _terminate_windows_descendants(proc.pid)
                finally:
                    proc.kill()
        else:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def _run_command(
    root: Path,
    command: str,
    timeout_sec: int = 60,
    cancel_check: Callable[[], bool] | None = None,
) -> str:
    if not isinstance(command, str) or not command.strip():
        raise ValueError("command is required")
    blocked_reason = _check_command_safety(command)
    if blocked_reason:
        raise PermissionError(f"Blocked potentially destructive command ({blocked_reason}).")
    timeout = max(1, min(int(timeout_sec or 60), 300))
    resolved_root = root.resolve()
    popen_kwargs: dict[str, Any] = {
        "shell": True,
        "cwd": str(resolved_root),
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
    }
    if os.name == "nt":
        popen_kwargs["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)
    else:
        popen_kwargs["start_new_session"] = True

    proc = subprocess.Popen(command, **popen_kwargs)
    stdout_chunks: list[str] = []
    stderr_chunks: list[str] = []

    def _drain(stream: Any, target: list[str], cap: int) -> None:
        if stream is None:
            return
        total = 0
        try:
            while True:
                chunk = stream.read(2048)
                if not chunk:
                    break
                if total < cap:
                    keep = chunk[: cap - total]
                    target.append(keep)
                    total += len(keep)
        finally:
            try:
                stream.close()
            except OSError:
                pass

    t_out = threading.Thread(target=_drain, args=(proc.stdout, stdout_chunks, MAX_CMD_STDOUT), daemon=True)
    t_err = threading.Thread(target=_drain, args=(proc.stderr, stderr_chunks, MAX_CMD_STDERR), daemon=True)
    t_out.start()
    t_err.start()

    deadline = time.monotonic() + timeout
    timed_out = False
    try:
        while proc.poll() is None:
            if cancel_check is not None and cancel_check():
                _terminate_process_tree(proc)
                raise InterruptedError("Command cancelled by user.")
            if time.monotonic() >= deadline:
                timed_out = True
                _terminate_process_tree(proc)
                break
            time.sleep(0.05)
    finally:
        if timed_out or proc.poll() is None:
            try:
                proc.wait(timeout=1.5)
            except Exception:
                pass
        t_out.join(timeout=1.0)
        t_err.join(timeout=1.0)

    out_text = "".join(stdout_chunks)[:MAX_CMD_STDOUT]
    err_text = "".join(stderr_chunks)[:MAX_CMD_STDERR]
    if timed_out:
        return json.dumps(
            {
                "exit_code": -1,
                "error": f"Command timed out after {timeout}s",
                "stdout": out_text,
                "stderr": err_text,
            },
            ensure_ascii=False,
        )
    return json.dumps(
        {
            "exit_code": proc.returncode,
            "stdout": out_text,
            "stderr": err_text,
        },
        ensure_ascii=False,
    )


def execute_workspace_tool(
    name: str,
    arguments: dict[str, Any],
    *,
    cwd: str,
    sandbox: str,
    allow_run_command: bool = True,
    cancel_check: Callable[[], bool] | None = None,
) -> tuple[str, str, str]:
    """Execute a workspace tool within sandbox boundaries and return (output, milestone_kind, milestone_label)."""
    args = arguments if isinstance(arguments, dict) else {}
    root = Path(cwd).resolve()
    if not root.is_dir():
        return json.dumps({"error": f"Workspace does not exist: {cwd}"}), "plan", f"{name} failed"

    if name in {"write_file", "edit_file", "delete_file", "run_command"} and sandbox != "workspace-write":
        kind = "commandExecution" if name == "run_command" else "fileChange"
        return (
            json.dumps({"error": f"Tool '{name}' is blocked in sandbox='{sandbox}'."}),
            kind,
            f"Blocked {name} (read-only)",
        )
    if name == "run_command" and not allow_run_command:
        return (
            json.dumps({"error": "Tool 'run_command' is disabled by provider or settings policy."}),
            "commandExecution",
            "Blocked run_command (disabled)",
        )

    if name == "list_dir":
        milestone_kind = "plan"
        milestone_label = f"list_dir {args.get('path', '.')}"
    elif name == "read_file":
        milestone_kind = "plan"
        milestone_label = f"read_file {args.get('path', '')}"
    elif name == "search_files":
        milestone_kind = "webSearch"
        milestone_label = f"search_files {str(args.get('pattern', ''))[:40]}"
    elif name in {"write_file", "edit_file", "delete_file"}:
        milestone_kind = "fileChange"
        milestone_label = f"{name} {args.get('path', '')}"
    elif name == "run_command":
        milestone_kind = "commandExecution"
        milestone_label = f"run_command {str(args.get('command', ''))[:50]}"
    else:
        return json.dumps({"error": f"Unknown tool: {name}"}), "plan", f"Unknown tool {name}"

    try:
        if name == "list_dir":
            output = _list_dir(root, str(args.get("path", ".")), int(args.get("max_entries", 120) or 120))
        elif name == "read_file":
            end_line = args.get("end_line")
            output = _read_file(
                root,
                str(args.get("path", "")),
                int(args.get("start_line", 1) or 1),
                int(end_line) if end_line is not None else None,
            )
        elif name == "search_files":
            output = _search_files(
                root,
                str(args.get("pattern", "")),
                str(args.get("path", ".")),
                str(args["glob"]) if args.get("glob") else None,
                int(args.get("max_results", 60) or 60),
            )
        elif name == "write_file":
            output = _write_file(root, str(args.get("path", "")), args.get("content", ""))
        elif name == "edit_file":
            output = _edit_file(
                root,
                str(args.get("path", "")),
                args.get("old_text", ""),
                args.get("new_text", ""),
                bool(args.get("replace_all", False)),
            )
        elif name == "delete_file":
            output = _delete_file(root, str(args.get("path", "")))
        else:
            output = _run_command(
                root,
                str(args.get("command", "")),
                int(args.get("timeout_sec", 60) or 60),
                cancel_check=cancel_check,
            )
    except InterruptedError:
        raise
    except (OSError, ValueError, TypeError, PermissionError) as exc:
        output = json.dumps({"error": str(exc)}, ensure_ascii=False)

    return output, milestone_kind, milestone_label[:120]
