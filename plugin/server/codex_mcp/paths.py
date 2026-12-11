"""Shared plugin data and UI bundle path resolution."""

from __future__ import annotations

import os
from pathlib import Path


def plugin_data_dir(explicit: Path | str | None = None) -> Path | None:
    configured = explicit or os.environ.get("CODEX_DATA_DIR", "").strip()
    return Path(configured).expanduser().resolve() if configured else None


def legacy_config_dir() -> Path:
    return Path.home() / ".gemini" / "config"


def data_file(env: str, name: str, directory: Path) -> Path:
    configured = os.environ.get(env, "").strip()
    return Path(configured).expanduser() if configured else directory / name


def resolve_ui_dist(server_dir: Path) -> Path:
    configured = os.environ.get("CODEX_UI_DIST_DIR", "").strip()
    if configured:
        return Path(configured).expanduser()
    plugin_dist = server_dir.parent / "ui" / "dist"
    return plugin_dist if plugin_dist.is_dir() else server_dir / "ui" / "dist"
