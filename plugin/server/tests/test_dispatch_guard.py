"""Unit and integration tests for v5 explicit auth lock, prompt sanity guard, and runtime footer separation."""

from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SERVER_DIR = Path(__file__).resolve().parents[1]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

import run_server
from codex_mcp.client import CodexAppServerClient
from codex_mcp.dispatch_guard import (
    RUNTIME_CONTEXT_MARKER,
    prepare_dispatch_prompt,
    validate_user_authorization,
)


def _sample_auth(kind: str = "slash_team", excerpt: str = "/team 帮我实现订单导出筛选功能") -> dict:
    return {
        "trigger_kind": kind,
        "user_instruction_excerpt": excerpt,
    }


def _sample_requirement() -> str:
    return (
        "# 需求：订单导出支持状态与时间筛选\n\n"
        "## 背景与目标\n"
        "用户在订单列表导出 CSV 时，可以按订单状态与近 N 天时间范围过滤，避免全量导出耗时过长。\n\n"
        "## 验收标准\n"
        "1. 按已支付状态导出仅包含已支付订单。\n"
        "2. 超过 90 天范围返回明确错误提示。"
    )


class DispatchGuardTests(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.repo = self.root / "repo"
        self.repo.mkdir()
        (self.repo / "README.md").write_text("# Demo\n", encoding="utf-8")
        self.enterContext(patch.dict(os.environ, {
            "CODEX_DATA_DIR": "", "CODEX_SETTINGS_FILE": "", "CODEX_TELEMETRY_FILE": "",
            "CODEX_PROVIDERS_FILE": "", "CODEX_JOBS_FILE": "", "CODEX_EXT_SESSIONS_FILE": "",
            "CODEX_SESSIONS_FILE": "", "CODEX_QUOTA_CACHE_FILE": "", "CODEX_CALL_DETAILS_DIR": "",
            "CODEX_TELEMETRY": "1", "CODEX_TELEMETRY_CONTENT": "1",
        }))

    def _init_git_repo(self) -> None:
        def git(*args: str) -> None:
            subprocess.run(["git", "-C", str(self.repo), *args], check=True, capture_output=True)

        git("init", "-b", "main")
        git("config", "user.name", "Test")
        git("config", "user.email", "test@example.com")
        git("add", ".")
        git("commit", "-m", "initial")

    def _client(self) -> CodexAppServerClient:
        c = CodexAppServerClient(data_dir=self.root / "data")
        self.addCleanup(c.shutdown)
        return c

    def _call(self, client: CodexAppServerClient, name: str, **arguments):
        return run_server.handle_message(
            client,
            {"method": "tools/call", "params": {"name": name, "arguments": arguments}},
        )

    def test_explicit_auth_gate_blocks_unsolicited_calls_and_placeholder_excerpts(self) -> None:
        client = self._client()
        self.assertTrue(client.settings.get_bool("require_explicit_codex_auth"))

        with patch.object(client, "_execute_turn") as mock_exec:
            resp = self._call(client, "codex_ask", prompt="分析一下当前目录结构")
            self.assertTrue(resp.get("isError"))
            self.assertIn("Auth Gate Blocked", resp["content"][0]["text"])
            mock_exec.assert_not_called()

            resp_task = self._call(
                client, "codex_run_task", cwd=str(self.repo), prompt=_sample_requirement(),
            )
            self.assertTrue(resp_task.get("isError"))
            self.assertIn("Auth Gate Blocked", resp_task["content"][0]["text"])
            mock_exec.assert_not_called()

            for bad_excerpt in ("", "auto", "自启动", "默认", "TODO", "顺手"):
                resp_bad = self._call(
                    client,
                    "codex_ask",
                    prompt="分析一下当前目录结构",
                    user_authorization={"trigger_kind": "slash_team", "user_instruction_excerpt": bad_excerpt},
                )
                self.assertTrue(resp_bad.get("isError"))
                self.assertIn("Auth Gate Blocked", resp_bad["content"][0]["text"])
            mock_exec.assert_not_called()

        with patch.object(client, "_execute_turn", return_value={"status": "completed", "text": "ok", "model": "gpt-6.2-sol"}):
            ok_resp = self._call(
                client,
                "codex_ask",
                prompt="分析一下当前目录结构",
                user_authorization=_sample_auth("explicit_natural_language", "让 Codex 帮我查一下根因"),
            )
            self.assertFalse(ok_resp.get("isError", False))
            self.assertEqual(ok_resp["structuredContent"]["auth_audit"]["trigger_kind"], "explicit_natural_language")
            self.assertTrue(ok_resp["structuredContent"]["auth_audit"]["verified"])

        # Direct helper validation
        res_off = validate_user_authorization(None, require_explicit_auth=False)
        self.assertEqual(res_off["trigger_kind"], "auth_gate_off")

    def test_prompt_sanity_guard_blocks_placeholders_and_allows_real_requirements(self) -> None:
        for bad in ("", "   ", "TODO", "优化一下", "修一下", "改个bug"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                prepare_dispatch_prompt(prompt=bad, sandbox="workspace-write", is_followup=False)

        # Follow-ups allow concise issue feedback (>= 4 compact chars, non-placeholder)
        followup = prepare_dispatch_prompt(
            prompt="导出超过90天时没有返回400错误，请修正。",
            sandbox="workspace-write",
            is_followup=True,
        )
        self.assertIn("Follow-up", followup["wire_prompt"])
        self.assertNotIn(RUNTIME_CONTEXT_MARKER, followup["display_prompt"])

        # Read-only prompts pass through untouched without footer
        ro = prepare_dispatch_prompt(prompt="查一下报错", sandbox="read-only", is_followup=False)
        self.assertEqual(ro["display_prompt"], "查一下报错")
        self.assertEqual(ro["wire_prompt"], "查一下报错")

    def test_wire_footer_is_idempotent_and_display_prompt_stays_clean(self) -> None:
        self._init_git_repo()
        (self.repo / "user_wip.txt").write_text("do not touch\n", encoding="utf-8")

        client = self._client()
        seen_prompts: list[str] = []

        def fake_exec(**kwargs):
            seen_prompts.append(kwargs["prompt"])
            with client._state_lock:
                client._threads["th-v5"] = {"model": "gpt-6.2-sol"}
            return {"status": "completed", "text": "done", "thread_id": "th-v5", "model": "gpt-6.2-sol"}

        req = _sample_requirement()
        with patch.object(client, "_execute_turn", side_effect=fake_exec):
            resp = self._call(
                client,
                "codex_run_task",
                cwd=str(self.repo),
                prompt=req,
                session_key="order-export",
                user_authorization=_sample_auth(),
            )
            self.assertFalse(resp.get("isError", False))
            call_id = resp["structuredContent"]["call_id"]

            # Wire prompt includes runtime context footer + dirty file protection
            self.assertEqual(len(seen_prompts), 1)
            self.assertIn(RUNTIME_CONTEXT_MARKER, seen_prompts[0])
            self.assertIn("user_wip.txt", seen_prompts[0])
            self.assertIn("不要反问是否确认开工", seen_prompts[0])

            # Display prompt stored in call details is pure user requirement without footer
            detail = client.get_call_detail(call_id)
            self.assertEqual(detail["prompt"], req)
            self.assertNotIn(RUNTIME_CONTEXT_MARKER, detail["prompt"])

            # Follow-up on same session uses concise follow-up footer
            resp2 = self._call(
                client,
                "codex_run_task",
                cwd=str(self.repo),
                session_key="order-export",
                prompt="时间范围大于90天时报错文案需要更清晰，请补上提示。",
                user_authorization=_sample_auth(),
            )
            self.assertFalse(resp2.get("isError", False))
            self.assertIn("Follow-up", seen_prompts[1])
            self.assertNotIn("user_wip.txt", seen_prompts[1])

        # Idempotent footer guard: if prompt already contains marker, do not append twice
        once = prepare_dispatch_prompt(prompt=seen_prompts[0], sandbox="workspace-write", is_followup=False)
        self.assertEqual(once["wire_prompt"].count(RUNTIME_CONTEXT_MARKER), 1)

    def test_resumed_session_fallback_reuses_first_turn_wire_prompt(self) -> None:
        self._init_git_repo()
        (self.repo / "dirty_note.txt").write_text("wip\n", encoding="utf-8")

        client = self._client()
        client.settings.update({"require_explicit_codex_auth": False})
        scope_key = client._session_scope_key("codex", str(self.repo), "feat-x")
        client._session_threads[scope_key] = "stale-thread-id"
        client._session_meta[scope_key] = {"thread_id": "stale-thread-id", "ephemeral": False}

        calls: list[tuple[str | None, str]] = []

        def fake_exec(**kwargs):
            calls.append((kwargs.get("thread_id"), kwargs["prompt"]))
            if kwargs.get("thread_id") == "stale-thread-id":
                raise RuntimeError("Thread 'stale-thread-id' could not be resumed")
            return {"status": "completed", "text": "recovered", "thread_id": "fresh-thread", "model": "gpt-6.2-sol"}

        with patch.object(client, "_execute_turn", side_effect=fake_exec):
            res = client.run_task(
                prompt="继续修正刚才的导出边界校验逻辑并运行单测。",
                cwd=str(self.repo),
                session_key="feat-x",
                sync_wait_sec=2,
            )
        self.assertEqual(res["thread_id"], "fresh-thread")
        self.assertEqual(len(calls), 2)
        self.assertIn("Follow-up", calls[0][1])
        self.assertNotIn("Follow-up", calls[1][1])
        self.assertIn("dirty_note.txt", calls[1][1])

    def test_legacy_brief_and_scope_audit_stripped_when_content_disabled(self) -> None:
        client = self._client()
        client.telemetry.include_content = False
        detail_file = client.telemetry.details.dir_path / "legacy123.json"
        detail_file.parent.mkdir(parents=True, exist_ok=True)
        detail_file.write_text(
            json.dumps({
                "call_id": "legacy123",
                "prompt": "secret prompt",
                "summary": "secret summary",
                "brief_sections": {"is_brief": True, "title": "secret", "sections": []},
                "brief_audit": {"mode": "structured_brief", "warnings": ["secret warn"]},
                "scope_audit": {"checked": True, "ok": False, "out_of_scope": ["secret/path.py"]},
                "auth_audit": {"verified": True, "trigger_kind": "slash_team", "user_instruction_excerpt": "secret quote"},
            }),
            encoding="utf-8",
        )
        sanitized = client.get_call_detail("legacy123")
        self.assertEqual(sanitized["prompt"], "")
        self.assertNotIn("brief_audit", sanitized)
        self.assertNotIn("scope_audit", sanitized)
        self.assertNotIn("brief_sections", sanitized)
        self.assertEqual(sanitized["auth_audit"]["user_instruction_excerpt"], "")


if __name__ == "__main__":
    unittest.main()
