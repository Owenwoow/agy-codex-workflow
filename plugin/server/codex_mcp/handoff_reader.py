"""Read current handoffs from each project's ACTIVE.md."""

from __future__ import annotations

from datetime import UTC, datetime
import os
from pathlib import Path
import re
from typing import Any


_MAX_BYTES = 16 * 1024
_TITLE = re.compile(r"^#\s+(.+)$", re.MULTILINE)
_FIELD = re.compile(r"^[ \t]*(?:[-*][ \t]+)?\**([^：:\r\n*]+)\**[ \t]*[：:]\**[ \t]*([^\r\n]*)", re.MULTILINE)
_FIELDS = {
    "status": ("状态", "status"),
    "updated_at": ("更新时间", "updated at", "updated_at"),
    "owner": ("当前负责人", "负责人", "owner", "current owner"),
    "workspace": ("工作区路径", "工作区", "workspace", "workspace path"),
}


def read_handoffs(project: str | None = None) -> dict[str, Any]:
    configured = os.environ.get("CODEX_HANDOFFS_DIR", "").strip()
    root = Path(configured).expanduser() if configured else Path.home() / ".agents" / "handoffs"
    items = []
    for path in root.glob("*/ACTIVE.md"):
        if (project is not None and path.parent.name.casefold() != project.casefold()
                or path.is_symlink() or path.parent.is_symlink()):
            continue
        try:
            if not path.is_file():
                continue
            with path.open("rb") as stream:
                modified = os.fstat(stream.fileno()).st_mtime_ns
                raw = stream.read(_MAX_BYTES + 1)
        except OSError:
            continue
        content = raw[:_MAX_BYTES].decode("utf-8-sig", errors="replace")
        title = _TITLE.search(content)
        metadata = {label.strip().casefold(): value.strip().strip("*").strip(chr(96)) for label, value in _FIELD.findall(content)}
        fields = {key: next((metadata[label] for label in labels if label in metadata), None) for key, labels in _FIELDS.items()}
        items.append((modified, {
            "project": path.parent.name, "path": str(path), "title": title[1].strip() if title else path.parent.name,
            **fields, "modified_at": datetime.fromtimestamp(modified / 1e9, UTC).isoformat(timespec="seconds"),
            "preview": content[:400], "content": content, "truncated": len(raw) > _MAX_BYTES,
        }))
    items.sort(key=lambda entry: (-entry[0], entry[1]["project"]))
    return {"handoffs_dir": str(root), "items": [item for _, item in items]}
