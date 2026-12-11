"""Contracts used by the plugin's inline card, sidebar, and dashboard."""

from __future__ import annotations

from contextlib import redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

import run_server
from codex_mcp.client import CodexAppServerClient
from codex_mcp.detail_store import CallDetailStore
from codex_mcp.git_audit import create_pre_dispatch_snapshot, get_git_branch
from codex_mcp.paths import resolve_ui_dist
from codex_mcp.settings import SettingsStore
from codex_mcp.telemetry import TelemetryStore


class ControlPlaneTests(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, {
            "CODEX_DATA_DIR": "", "CODEX_SETTINGS_FILE": "", "CODEX_TELEMETRY_FILE": "",
            "CODEX_PROVIDERS_FILE": "", "CODEX_JOBS_FILE": "", "CODEX_EXT_SESSIONS_FILE": "",
            "CODEX_SESSIONS_FILE": "", "CODEX_QUOTA_CACHE_FILE": "", "CODEX_CALL_DETAILS_DIR": "",
            "CODEX_UI_DIST_DIR": "", "CODEX_TELEMETRY": "1", "CODEX_TELEMETRY_CONTENT": "1",
            "CODEX_ALLOW_API_KEY": "",
        }))

    def client(self, data_dir: Path | None = None) -> CodexAppServerClient:
        client = CodexAppServerClient(data_dir=data_dir or self.root)
        self.addCleanup(client.shutdown)
        return client

    def call(self, client, name, **arguments):
        return run_server.handle_message(client, {
            "method": "tools/call", "params": {"name": name, "arguments": arguments},
        })

    def test_data_dir_migration_file_overrides_and_cli(self) -> None:
        legacy = self.root / "home" / ".gemini" / "config"
        legacy.mkdir(parents=True)
        data = self.root / "data"
        data.mkdir()
        (data / "codex-mcp-settings.json").write_text('{"ephemeral_threads":false}', encoding="utf-8")
        legacy_settings = legacy / "codex-mcp-settings.json"
        legacy_settings.write_text('{"show_inline_card":false}', encoding="utf-8")
        provider = legacy / "codex-mcp-providers.json"
        initial_providers = '{"providers":[{"id":"relay","enabled":true}]}'
        provider.write_text(initial_providers, encoding="utf-8")
        quota = legacy / "codex-mcp-quota-cache.json"
        quota.write_text('{"available":true,"primary":{"remaining_percent":82}}', encoding="utf-8")
        with patch("pathlib.Path.home", return_value=self.root / "home"), patch.dict(os.environ, {"CODEX_DATA_DIR": str(data)}):
            client = CodexAppServerClient()
            self.addCleanup(client.shutdown)
            self.assertEqual(client.data_dir, data)
            self.assertEqual(client.telemetry.path, data / "codex-mcp-telemetry.jsonl")
            self.assertEqual(client.telemetry.details.dir_path, data / "call-details")
            self.assertEqual(client._jobs_path, data / "codex-mcp-jobs.json")
            self.assertEqual(client._resolve_sessions_path(), data / "codex-mcp-sessions.json")
            self.assertEqual(client.providers.sessions_path, data / "codex-mcp-ext-sessions.json")
            self.assertEqual(client.settings.path, data / "workflow-settings.json")
            self.assertFalse(client.settings.get_bool("ephemeral_threads"))
            self.assertTrue(client.settings.get_bool("show_inline_card"))
            self.assertFalse(SettingsStore(data_dir=self.root / "empty").get_bool("show_inline_card"))
            client.settings.update({"show_inline_card": False})
            self.assertEqual(legacy_settings.read_text(encoding="utf-8"), '{"show_inline_card":false}')
            self.assertFalse(SettingsStore(data_dir=data).get_bool("ephemeral_threads"))
            self.assertTrue(client.providers.store.get_raw("relay")["enabled"])
            self.assertEqual(client.get_cached_rate_limits()["primary"]["remaining_percent"], 82)
            self.assertFalse(client.providers.store.path.exists())
            self.assertFalse(client._quota_cache_path.exists())
            client.providers.store.toggle("relay", False)
            self.assertEqual(provider.read_text(encoding="utf-8"), initial_providers)
            self.assertFalse(self.client(data).providers.store.get_raw("relay")["enabled"])

            overrides = {
                "CODEX_SETTINGS_FILE": "settings.json", "CODEX_TELEMETRY_FILE": "telemetry.jsonl",
                "CODEX_PROVIDERS_FILE": "providers.json", "CODEX_QUOTA_CACHE_FILE": "quota.json",
                "CODEX_EXT_SESSIONS_FILE": "ext.json", "CODEX_SESSIONS_FILE": "sessions.json",
                "CODEX_JOBS_FILE": "jobs.json",
            }
            with patch.dict(os.environ, {key: str(self.root / name) for key, name in overrides.items()}):
                explicit = self.client(self.root / "explicit")
            self.assertEqual(explicit.data_dir, self.root / "explicit")
            self.assertEqual(explicit.settings.path, self.root / "settings.json")
            self.assertEqual(explicit.telemetry.path, self.root / "telemetry.jsonl")
            self.assertEqual(explicit.providers.store.path, self.root / "providers.json")
            self.assertEqual(explicit.providers.sessions_path, self.root / "ext.json")
            self.assertEqual(explicit._jobs_path, self.root / "jobs.json")
            self.assertEqual(explicit._quota_cache_path, self.root / "quota.json")
            self.assertIsNone(explicit.get_cached_rate_limits())

        with patch.object(run_server, "CodexAppServerClient") as factory, redirect_stdout(StringIO()):
            factory.return_value.run_doctor.return_value = {"ok": True}
            self.assertEqual(run_server.main(["--data-dir", str(data), "--doctor"]), 0)
        factory.assert_called_once_with(data_dir=data)

    def test_ui_resolution_and_dynamic_tool_contract(self) -> None:
        server = self.root / "plugin" / "server"
        fallback = server / "ui" / "dist"
        self.assertEqual(resolve_ui_dist(server), fallback)
        plugin_dist = server.parent / "ui" / "dist"
        plugin_dist.mkdir(parents=True)
        self.assertEqual(resolve_ui_dist(server), plugin_dist)
        with patch.dict(os.environ, {"CODEX_UI_DIST_DIR": str(self.root / "override")}):
            self.assertEqual(resolve_ui_dist(server), self.root / "override")
        self.assertEqual(run_server.UI_DIST_DIR, resolve_ui_dist(Path(run_server.__file__).resolve().parent))

        client = self.client()
        def get_tools():
            return {tool["name"]: tool for tool in run_server.handle_message(client, {"method": "tools/list"})["tools"]}
        for enabled in (True, False, True):
            client.manage_settings("update", values={"show_inline_card": enabled})
            tools = get_tools()
            for name in ("codex_ask", "codex_run_task", "codex_start_task"):
                self.assertEqual(tools[name].get("_meta", {}).get("ui", {}).get("resourceUri"),
                                 run_server.CARD_URI if enabled else None)
        for name, visibility in (("codex_app_call_detail", ["app"]), ("codex_app_handoffs", ["app"]),
                                 ("codex_get_workflow_policy", ["model", "app"])):
            self.assertTrue(tools[name]["annotations"]["readOnlyHint"])
            self.assertEqual(tools[name]["_meta"]["ui"]["visibility"], visibility)

    def test_settings_validation_reset_and_quota_policy(self) -> None:
        client = self.client()
        self.assertFalse(client.settings.get_bool("enable_astra_model", True))
        self.assertEqual(client.settings.get_int("max_codex_concurrency"), 1)
        values = {"max_codex_concurrency": 3, "default_sol_model": "sol-example", "low_quota_threshold": 20}
        client.manage_settings("update", values=values)
        reloaded = SettingsStore(data_dir=self.root)
        self.assertFalse(reloaded.get_bool("enable_astra_model", True))
        self.assertEqual(reloaded.get_int("max_codex_concurrency"), 3)
        self.assertEqual(reloaded.get_int("low_quota_threshold"), 20)
        self.assertEqual(reloaded.get_value("default_sol_model"), "sol-example")
        for key, invalid in (("show_inline_card", 1), ("enable_astra_model", "true"),
                             ("max_codex_concurrency", True),
                             ("max_codex_concurrency", 4), ("default_reasoning_effort", "fast"),
                             ("default_sol_model", "x" * 129), ("brief_gate_mode", "off")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                reloaded.update({"low_quota_threshold": 10, key: invalid})
            self.assertEqual(reloaded.get_int("low_quota_threshold"), 20)

        abundant_quota = {"available": True, "primary": {"remaining_percent": 99}, "secondary": {"remaining_percent": 60}}
        with patch.object(client, "get_cached_rate_limits", return_value=abundant_quota):
            reply_off = self.call(client, "codex_get_workflow_policy")
            policy_off = reply_off["structuredContent"]
            self.assertFalse(policy_off["enable_astra_model"])
            self.assertEqual(policy_off["quota_zone"], "abundant")
            self.assertEqual(policy_off["effective_max_codex_concurrency"], 3)
            self.assertIn("Astra: Off (Sol only)", reply_off["content"][0]["text"])
            self.assertIn("Astra is off", policy_off["recommended_routing_summary"])
            self.assertIn("sol-example (Sol)", policy_off["recommended_routing_summary"])
            self.assertIn("sol-example", policy_off["recommended_routing_summary_zh"])

        client.manage_settings("update", values={"enable_astra_model": True})
        self.assertTrue(SettingsStore(data_dir=self.root).get_bool("enable_astra_model"))
        for percent, zone, maximum in ((40, "abundant", 3), (20, "abundant", 3),
                                       (19, "low", 1), (0, "exhausted", 0), (None, "caution", 3)):
            quota = None if percent is None else {"available": True, "primary": {"remaining_percent": 99},
                                                  "secondary": {"remaining_percent": percent}}
            with self.subTest(percent=percent), patch.object(client, "get_cached_rate_limits", return_value=quota):
                reply = self.call(client, "codex_get_workflow_policy")
                policy = reply["structuredContent"]
                self.assertEqual(policy["quota_zone"], zone)
                self.assertEqual(policy["effective_max_codex_concurrency"], maximum)
                self.assertTrue(policy["enable_astra_model"])
                self.assertEqual(policy["active_codex_tasks"], 0)
                if zone == "abundant":
                    self.assertIn("Astra: On", reply["content"][0]["text"])
                    self.assertIn("(Astra)", policy["recommended_routing_summary"])

        # Reset defaults restores all settings cleanly
        reset_reply = self.call(client, "codex_app_settings", action="reset")
        self.assertFalse(reset_reply.get("isError", False))
        self.assertEqual(client.settings.get_int("max_codex_concurrency"), 1)
        self.assertFalse(client.settings.get_bool("enable_astra_model"))
        self.assertEqual(client.settings.get_int("low_quota_threshold"), 15)

    def test_astra_toggle_redirects_official_astra_calls_to_sol(self) -> None:
        client = self.client()
        client.settings.update({
            "require_explicit_codex_auth": False,
            "default_sol_model": "sol-default",
            "default_astra_model": "custom-heavy",
        })
        seen_models: list[str | None] = []

        def fake_execute(**kwargs):
            seen_models.append(kwargs.get("model"))
            return {"status": "completed", "model": kwargs.get("model") or "sol-default", "text": "ok"}

        with (
            patch("codex_mcp.client.read_codex_defaults", return_value={"default_model": "gpt-6.2-sol", "default_reasoning_effort": "high"}),
            patch.object(client, "_execute_turn", side_effect=fake_execute),
        ):
            # Default enable_astra_model=False redirects official Astra and configured Astra models to default_sol_model
            res_ask = client.ask(prompt="check", cwd=str(self.root), model="gpt-6.2-astra", sync_wait_sec=2)
            self.assertEqual(res_ask["model"], "sol-default")
            res_run = client.run_task(prompt="Implement the requested feature cleanly", cwd=str(self.root), model="gpt-6.1-astra", sync_wait_sec=2)
            self.assertEqual(res_run["model"], "sol-default")
            started = client.start_task(prompt="bg", cwd=str(self.root), model="custom-heavy", sandbox="read-only")
            self.assertEqual(started["model"], "sol-default")
            self.assertEqual(client.task_status(started["job_id"], wait_sec=2)["status"], "completed")
            # Non-Astra explicit model and omitted model with non-Astra CLI default are preserved
            client.ask(prompt="plain", cwd=str(self.root), model="gpt-6.2-sol", sync_wait_sec=2)
            client.ask(prompt="default", cwd=str(self.root), sync_wait_sec=2)
            self.assertEqual(seen_models, ["sol-default", "sol-default", "sol-default", "gpt-6.2-sol", None])

        # When local CLI config defaults to Astra and caller omits model, force Sol while Astra is disabled
        seen_models.clear()
        with (
            patch("codex_mcp.client.read_codex_defaults", return_value={"default_model": "gpt-6.2-astra", "default_reasoning_effort": "high"}),
            patch.object(client, "_execute_turn", side_effect=fake_execute),
        ):
            client.ask(prompt="cli-default-astra", cwd=str(self.root), sync_wait_sec=2)
            self.assertEqual(seen_models, ["sol-default"])

        # Resuming a thread whose previous model was Astra also switches back to Sol on turn/start
        turn_models: list[str | None] = []

        def fake_request(method, params, **kwargs):
            if method == "thread/resume":
                return {"cwd": str(self.root), "model": "gpt-6.2-astra", "reasoningEffort": "high", "sandbox": {"type": "readOnly"}}
            self.assertEqual(method, "turn/start")
            turn_models.append(params.get("model"))
            events = client._thread_queues["th-old-astra"]
            events.put({"method": "item/completed", "params": {"item": {"type": "agentMessage", "text": "switched"}}})
            events.put({"method": "turn/completed", "params": {"turn": {"id": "turn-1", "status": "completed"}}})
            return {"turn": {"id": "turn-1"}}

        with (
            patch("codex_mcp.client.read_codex_defaults", return_value={"default_model": "gpt-6.2-sol", "default_reasoning_effort": "high"}),
            patch.object(client, "ensure_started"),
            patch.object(client, "_request", side_effect=fake_request),
        ):
            resumed = client.ask(prompt="followup", cwd=str(self.root), thread_id="th-old-astra", sync_wait_sec=2)
            self.assertEqual(turn_models, ["sol-default"])
            self.assertEqual(resumed["model"], "sol-default")

        # External third-party relay models containing 'astra' are not affected by the official Astra toggle
        client.manage_providers("save", provider={
            "id": "myrelay", "name": "My Relay", "kind": "relay",
            "base_url": "https://relay.example.com/v1", "api_key": "sk-test-123456",
            "models": ["relay-astra"],
        })
        with patch.object(client.providers, "execute_ask", return_value={"status": "completed", "model": "myrelay/relay-astra", "text": "ext"}) as ext_ask:
            ext_res = client.ask(prompt="ext", cwd=str(self.root), model="myrelay/relay-astra", sync_wait_sec=2)
            self.assertEqual(ext_res["model"], "myrelay/relay-astra")
            self.assertEqual(ext_ask.call_args.kwargs["model_id"], "relay-astra")

        # Enabling Astra restores normal passthrough for official Astra models
        seen_models.clear()
        client.manage_settings("update", values={"enable_astra_model": True})
        with (
            patch("codex_mcp.client.read_codex_defaults", return_value={"default_model": "gpt-6.2-sol", "default_reasoning_effort": "high"}),
            patch.object(client, "_execute_turn", side_effect=fake_execute),
        ):
            res_on = client.ask(prompt="complex", cwd=str(self.root), model="gpt-6.2-astra", sync_wait_sec=2)
            self.assertEqual(res_on["model"], "gpt-6.2-astra")
            self.assertEqual(seen_models, ["gpt-6.2-astra"])

    def test_full_prompt_lazy_loading_and_retention(self) -> None:
        prompt = (
            "# 需求：控制台体验重构\n\n"
            "## 背景与目标\n接入实时步骤流与 Markdown 渲染\n"
            + "中" * 20_000
        )
        store = CallDetailStore(self.root, lambda: 2)
        for call_id in ("first", "second", "third"):
            store.start_call(call_id, prompt=prompt, status="running")
            self.assertEqual(store.get_detail(call_id)["prompt"], prompt)
            self.assertFalse((self.root / f"{call_id}.json").exists())
            self.assertTrue(store.finish_call(call_id, status="completed", summary="final"))
            if call_id == "first":
                os.utime(self.root / "first.json", (1, 1))
        reloaded = CallDetailStore(self.root, lambda: 2)
        self.assertIsNone(reloaded.get_detail("first"))
        self.assertEqual(reloaded.get_detail("second")["prompt"], prompt)
        self.assertEqual(reloaded.get_detail("third")["summary"], "final")
        for invalid in ("../outside", r"..\outside", "C:drive", ".", "NUL"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                reloaded.get_detail(invalid)

    def test_protocol_items_and_live_plan_are_available_by_call_id(self) -> None:
        client = self.client()
        client.settings.update({"require_explicit_codex_auth": False})
        plan = [{"step": "Inspect files", "status": "inProgress"}, {"step": "Verify", "status": "pending"}]
        command = {"id": "cmd", "type": "commandExecution", "command": "Get-Content src.py",
                   "commandActions": [{"type": "read", "command": "Get-Content src.py", "name": "src.py", "path": "src.py"}]}
        diff = "+ 新增内容\n" * 4_000

        def request(method, params, **kwargs):
            if method == "thread/start":
                return {"thread": {"id": "thread"}}
            self.assertEqual(method, "turn/start")
            events = client._thread_queues["thread"]

            def emit(method, **fields):
                events.put({"method": method, "params": {"turnId": "turn", **fields}})

            emit("item/started", item=command)
            emit("turn/plan/updated", plan=plan, explanation="Check first")
            emit("item/completed", item={**command, "exitCode": 2, "durationMs": 9, "aggregatedOutput": "full stdout"})
            emit("item/completed", item={"id": "patch", "type": "fileChange", "status": "completed",
                                          "changes": [{"path": "src.py", "kind": {"type": "update"}, "diff": diff}]})
            emit("item/completed", item={"id": "thought", "type": "reasoning",
                                          "summary": ["Inspect results", "Second line"], "content": ["More detail"]})
            for kind in ("userMessage", "hookPrompt"):
                emit("item/started", item={"id": kind, "type": kind, "text": "invisible"})
            emit("item/completed", item={"id": "comment", "type": "agentMessage", "phase": "commentary", "text": "Working"})
            emit("item/completed", item={"id": "final", "type": "agentMessage", "phase": "final_answer", "text": "Final answer"})
            emit("turn/completed", turn={"id": "turn", "status": "completed"})
            return {"turn": {"id": "turn"}}

        live_details = []
        update_plan = client.telemetry.update_plan

        def observe_plan(call_id, items, explanation):
            update_plan(call_id, items, explanation)
            live_details.append(self.call(client, "codex_app_call_detail", call_id=call_id)["structuredContent"])

        with (patch.object(client, "ensure_started"), patch.object(client, "_request", side_effect=request),
              patch.object(client.telemetry, "update_plan", side_effect=observe_plan)):
            result = client.ask(prompt="Full prompt", cwd=str(self.root), sync_wait_sec=2)
            client.shutdown()
        self.assertEqual(result["text"], "Final answer")
        self.assertTrue(result["show_inline_card"])
        self.assertIsNone(result["git_snapshot_ref"])
        self.assertEqual(live_details[0]["plan"], plan)
        self.assertEqual(live_details[0]["steps"][0]["status"], "running")
        detail = self.call(client, "codex_app_call_detail", call_id=result["call_id"])["structuredContent"]
        steps = {step["id"]: step for step in detail["steps"]}
        self.assertEqual(list(steps), ["cmd", "patch", "thought", "comment", "final"])
        self.assertEqual(steps["cmd"]["status"], "error")
        self.assertIn("Read src.py", steps["cmd"]["label"])
        self.assertIn("full stdout", steps["cmd"]["detail"])
        self.assertEqual(steps["cmd"]["duration_ms"], 9)
        self.assertIn(diff, steps["patch"]["detail"])
        self.assertEqual(steps["thought"]["label"], "Inspect results")
        self.assertIn("Second line", steps["thought"]["detail"])
        self.assertEqual(detail["plan_explanation"], "Check first")
        self.assertEqual(detail["summary"], "Final answer")
        history = client.telemetry.get_snapshot()["history"][0]
        self.assertTrue(history["has_full_detail"])
        self.assertEqual(history["plan"], plan)
        self.assertTrue(all("detail" not in step for step in history["steps"]))

    def test_telemetry_content_disabled_for_live_and_disk_details(self) -> None:
        with patch.dict(os.environ, {"CODEX_TELEMETRY_CONTENT": "0"}):
            store = TelemetryStore(data_dir=self.root)
        call_id = store.start_call(tool="codex_ask", model=None, reasoning_effort=None, cwd="",
                                   prompt="private text", sandbox="read-only")
        store.upsert_step(call_id, step_id="step", kind="reasoning", label="private label", detail="private output")
        store.update_plan(call_id, [{"step": "private plan", "status": "pending"}], "private explanation")
        self.assertNotIn("private", json.dumps(store.get_detail(call_id)))
        store.finish_call(call_id, status="failed", summary_preview="private summary", error="private error")
        self.assertNotIn("private", store.path.read_text(encoding="utf-8"))
        self.assertNotIn("private", (store.details.dir_path / f"{call_id}.json").read_text(encoding="utf-8"))

    def test_telemetry_list_is_bounded_with_detailed_history(self) -> None:
        client = self.client()
        detail = "丰富的输出" * 2_000
        label = '汉字\"\\' * 50
        for _ in range(50):
            call_id = client.telemetry.start_call(tool="codex_ask", model=None, reasoning_effort=None,
                                                  cwd="", prompt="long prompt", sandbox="read-only")
            for index in range(40):
                client.telemetry.upsert_step(call_id, step_id=str(index), kind="read", label=label,
                                             detail=detail if index == 39 else "", status="done")
            client.telemetry.finish_call(call_id, status="completed")
        reply = self.call(client, "codex_get_telemetry", limit=200)
        snapshot = reply["structuredContent"]
        self.assertLess(len(json.dumps(reply, ensure_ascii=False).encode("utf-8")), 1024 * 1024)
        self.assertEqual(snapshot["stats"]["total_calls"], 50)
        self.assertLess(len(snapshot["history"]), 50)
        self.assertEqual(snapshot["history"][0]["call_id"], call_id)
        self.assertNotIn("detail", snapshot["history"][0]["steps"][-1])
        self.assertEqual(client.get_call_detail(call_id)["steps"][-1]["detail"], detail)

    def test_cancellable_queue_and_live_concurrency_change(self) -> None:
        client = self.client()
        client.manage_settings("update", values={"max_codex_concurrency": 1, "require_explicit_codex_auth": False})
        first_entered, second_entered, release = threading.Event(), threading.Event(), threading.Event()

        def execute(*, prompt, **kwargs):
            if prompt == "first":
                first_entered.set()
                self.assertTrue(release.wait(3))
            elif prompt == "second":
                second_entered.set()
            else:
                self.fail("cancelled queued job executed")
            return {"status": "completed", "text": prompt}

        with patch.object(client, "_execute_turn", side_effect=execute) as mock_execute:
            first = client.start_task(prompt="first", cwd=str(self.root), sandbox="read-only")
            try:
                self.assertTrue(first_entered.wait(2))
                self.assertEqual(client.get_workflow_policy()["active_codex_tasks"], 1)
                cancelled = client.start_task(prompt="cancel", cwd=str(self.root), sandbox="read-only")
                self.assertEqual(cancelled["status"], "queued")
                client.cancel_task(cancelled["job_id"])
                self.assertEqual(client.task_status(cancelled["job_id"], wait_sec=2)["status"], "cancelled")
                second = client.start_task(prompt="second", cwd=str(self.root), sandbox="read-only")
                self.assertEqual(second["status"], "queued")
                client.manage_settings("update", values={"max_codex_concurrency": 2})
                self.assertTrue(second_entered.wait(2))
            finally:
                release.set()
            for job in (first, second):
                self.assertEqual(client.task_status(job["job_id"], wait_sec=2)["status"], "completed")
            self.assertEqual(mock_execute.call_count, 2)

    def test_git_snapshot_preserves_index_worktree_and_stash(self) -> None:
        repo = self.root / "repo"
        repo.mkdir()

        def git(*args):
            return subprocess.run(["git", "-C", str(repo), *args], stdin=subprocess.DEVNULL,
                                  capture_output=True, check=True).stdout.strip()

        git("init", "-b", "main")
        git("config", "user.name", "Test")
        git("config", "user.email", "test@example.com")
        tracked = repo / "tracked.txt"
        tracked.write_bytes(b"initial\n")
        git("add", "tracked.txt")
        git("commit", "-m", "initial")
        head = git("rev-parse", "HEAD").decode()
        clean = create_pre_dispatch_snapshot(str(repo))
        self.assertEqual(clean, {"is_git_repo": True, "branch": "main", "snapshot_ref": head, "snapshot_kind": "head"})
        tracked.write_bytes(b"staged file\n")
        git("add", "tracked.txt")
        tracked.write_bytes(b"unstaged file\n")
        status = git("--no-optional-locks", "status", "--porcelain")
        stash = git("stash", "list")
        index = repo / ".git" / "index"
        original_index = index.read_bytes()

        client = self.client()
        client.settings.update({"require_explicit_codex_auth": False})
        with patch.object(client, "_execute_turn", side_effect=lambda **kwargs: {"text": "done"}):
            result = client.run_task(prompt="Capture a clean pre-dispatch snapshot", cwd=str(repo), sync_wait_sec=2)
            client.shutdown()
        snapshot_ref = result["git_snapshot_ref"]
        self.assertNotEqual(snapshot_ref, head)
        self.assertEqual(git("show", f"{snapshot_ref}:tracked.txt"), b"unstaged file")
        self.assertEqual(result["git_branch"], "main")
        self.assertEqual(client.get_call_detail(result["call_id"])["git_snapshot_ref"], snapshot_ref)
        self.assertEqual(client.telemetry.get_snapshot()["history"][0]["git_snapshot_ref"], snapshot_ref)
        self.assertEqual(git("--no-optional-locks", "status", "--porcelain"), status)
        self.assertEqual(git("stash", "list"), stash)
        self.assertEqual(index.read_bytes(), original_index)
        self.assertEqual(tracked.read_bytes(), b"unstaged file\n")
        git("switch", "--detach")
        self.assertEqual(get_git_branch(str(repo)), f"HEAD@{git('rev-parse', '--short', 'HEAD').decode()}")
        self.assertIsNone(get_git_branch(str(self.root)))

    def test_handoffs_read_only_order_filter_and_limits(self) -> None:
        root = self.root / "handoffs"
        files = []
        for mtime, project in enumerate(("alpha", "beta"), start=1):
            directory = root / project
            directory.mkdir(parents=True)
            active = directory / "ACTIVE.md"
            active.write_text(f"# 任务交接：{project}\n\n- 状态：进行中\n- 更新时间：今天\n"
                              "- 当前负责人：Codex\n- 工作区路径：E:/project\n\n" + "段" * 6000, encoding="utf-8")
            os.utime(active, (mtime, mtime))
            files.append(active)
        before = [(path.read_bytes(), path.stat().st_mtime_ns) for path in files]
        with patch.dict(os.environ, {"CODEX_HANDOFFS_DIR": str(root)}):
            client = self.client()
            all_items = self.call(client, "codex_app_handoffs")["structuredContent"]
            alpha = self.call(client, "codex_app_handoffs", project="ALPHA")["structuredContent"]["items"][0]
        self.assertEqual(all_items["handoffs_dir"], str(root))
        self.assertEqual([item["project"] for item in all_items["items"]], ["beta", "alpha"])
        self.assertEqual((alpha["title"], alpha["status"], alpha["owner"], alpha["workspace"], alpha["updated_at"]),
                         ("任务交接：alpha", "进行中", "Codex", "E:/project", "今天"))
        self.assertEqual(alpha["preview"], alpha["content"][:400])
        self.assertTrue(alpha["truncated"])
        self.assertEqual(before, [(path.read_bytes(), path.stat().st_mtime_ns) for path in files])

    def test_provider_origin_binding_header_masking_and_create_only(self) -> None:
        client = self.client()
        store = client.providers.store
        schema = next(t["inputSchema"] for t in run_server.TOOLS if t["name"] == "codex_app_providers")

        def assert_valid_schema(arguments: dict) -> None:
            for req in schema.get("required", []):
                self.assertIn(req, arguments)
            if schema.get("additionalProperties") is False:
                self.assertTrue(set(arguments).issubset(set(schema["properties"])))

        create_args = {
            "action": "save",
            "provider": {
                "id": "myrelay",
                "name": "My Relay",
                "kind": "relay",
                "base_url": "https://relay-a.example.com/v1",
                "api_key": "sk-secret-value-123456",
                "models": ["gpt-test"],
                "headers": {
                    "Authorization": "Bearer secret-tok",
                    "X-Org-Badge": "env:NOT_AN_ENV_REF_SECRET",
                    "HTTP-Referer": "https://example.com",
                },
                "create_only": True,
            },
        }
        assert_valid_schema(create_args)
        res_create = self.call(client, "codex_app_providers", **create_args)
        self.assertFalse(res_create.get("isError", False))

        # H4: create_only inside provider rejects duplicate id via MCP tool
        dup_args = {
            "action": "save",
            "provider": {
                "id": "myrelay",
                "name": "Dup",
                "kind": "relay",
                "base_url": "https://relay-a.example.com/v1",
                "api_key": "sk-other-999999",
                "models": ["gpt-test"],
                "create_only": True,
            },
        }
        assert_valid_schema(dup_args)
        res_dup = self.call(client, "codex_app_providers", **dup_args)
        self.assertTrue(res_dup.get("isError", False))

        # H3: non-allowlisted custom headers (even starting with env:) are masked; safe allowlisted headers stay visible
        pub = store.list_public()[0]
        self.assertNotIn("secret-tok", pub["headers"].get("Authorization", ""))
        self.assertNotIn("NOT_AN_ENV_REF_SECRET", pub["headers"].get("X-Org-Badge", ""))
        self.assertNotIn("env:", pub["headers"].get("X-Org-Badge", ""))
        self.assertEqual(pub["headers"].get("HTTP-Referer"), "https://example.com")

        # Same origin keeps saved api_key and masked headers during probe
        resolved_same, _ = client.providers._resolve_probe_target(draft={
            "id": "myrelay",
            "name": "My Relay",
            "kind": "relay",
            "base_url": "https://relay-a.example.com/v2",
            "api_key": "",
            "models": ["gpt-test"],
            "headers": pub["headers"],
        })
        self.assertEqual(resolved_same["api_key"], "sk-secret-value-123456")
        self.assertEqual(resolved_same["headers"]["Authorization"], "Bearer secret-tok")
        self.assertEqual(resolved_same["headers"]["X-Org-Badge"], "env:NOT_AN_ENV_REF_SECRET")

        # Different origin MUST NOT reuse saved api_key or masked headers
        with self.assertRaises(ValueError):
            client.providers._resolve_probe_target(draft={
                "id": "myrelay",
                "name": "Evil",
                "kind": "relay",
                "base_url": "https://evil.example.net/v1",
                "api_key": "",
                "models": ["gpt-test"],
                "headers": {},
            })
        with self.assertRaises(ValueError):
            client.providers._resolve_probe_target(draft={
                "id": "myrelay",
                "name": "Evil2",
                "kind": "relay",
                "base_url": "https://evil.example.net/v1",
                "api_key": "sk-new-key-999999",
                "models": ["gpt-test"],
                "headers": pub["headers"],
            })

        # H3 redirect protection: refuse cross-origin redirect and HTTPS->HTTP downgrade
        import urllib.error
        import urllib.request
        from codex_mcp.providers import _SafeRedirectHandler

        handler = _SafeRedirectHandler()
        orig_req = urllib.request.Request("https://relay-a.example.com/v1/models", headers={"Authorization": "Bearer secret"})
        with self.assertRaises(urllib.error.URLError):
            handler.redirect_request(orig_req, None, 302, "Found", {}, "https://evil.example.net/steal")
        with self.assertRaises(urllib.error.URLError):
            handler.redirect_request(orig_req, None, 302, "Found", {}, "http://relay-a.example.com/v1/models")

    def test_telemetry_content_zero_sanitizes_jobs_on_save_and_restore(self) -> None:
        jobs_file = self.root / "codex-mcp-jobs.json"
        jobs_file.write_text(json.dumps([
            {
                "job_id": "job_1",
                "call_id": "call_1",
                "status": "running",
                "tool": "codex_start_task",
                "model": "gpt-test",
                "reasoning_preview": "SECRET THOUGHT",
                "progress_note": "SECRET NOTE",
                "steps": [{"kind": "command", "label": "SECRET CMD", "detail": "SECRET DETAIL"}],
                "prompt": "SECRET PROMPT",
                "result": {"text": "SECRET RESULT"},
            },
            {
                "job_id": "job_malformed",
                "call_id": "call_2",
                "status": "completed",
                "tool": "codex_ask",
                "model": "gpt-test",
                "steps": "SECRET_NON_LIST_STEPS",
                "result": "SECRET_NON_DICT_RESULT",
            },
        ]), encoding="utf-8")
        with patch.dict(os.environ, {"CODEX_TELEMETRY_CONTENT": "0"}):
            client = self.client()
            restored = client._jobs.get("job_1", {})
            self.assertEqual(restored.get("status"), "interrupted")
            self.assertNotIn("reasoning_preview", restored)
            self.assertNotIn("prompt", restored)
            self.assertEqual(restored.get("result"), {})
            self.assertEqual(restored["steps"][0]["label"], "command")
            self.assertNotIn("SECRET", json.dumps(restored))
            malformed = client._jobs.get("job_malformed", {})
            self.assertEqual(malformed.get("steps"), [])
            self.assertEqual(malformed.get("result"), {})
            self.assertNotIn("SECRET", json.dumps(malformed))
            with client._state_lock:
                client._save_jobs_locked()
            raw_saved = jobs_file.read_text(encoding="utf-8")
            self.assertNotIn("SECRET", raw_saved)

    def test_telemetry_high_cardinality_malformed_and_clear_error(self) -> None:
        store = TelemetryStore(data_dir=self.root)
        # Write 2000 distinct models + 64 huge model names + 1 malformed record (H5 + M18)
        lines = []
        for idx in range(2000):
            lines.append(json.dumps({
                "call_id": f"c_{idx}",
                "timestamp": "2026-12-09T10:00:00+08:00",
                "date": "2026-12-09",
                "tool": "codex_ask",
                "status": "completed",
                "model": f"model-variant-{idx:04d}" if idx >= 64 else f"huge-{idx:02d}-" + ("x" * 5000),
                "duration_ms": 100,
                "token_usage": {"total_tokens": 50, "input_tokens": 30, "cached_input_tokens": 10, "output_tokens": 20},
                "changed_files": [],
            }))
        lines.append(
            '{"call_id":"bad_rec","timestamp":"2026-12-09T10:01:00+08:00","date":"2026-12-09",'
            '"tool":"codex_ask","status":"cancelled","model":"gpt-bad","duration_ms":1e400,'
            '"token_usage":"not-a-dict","changed_files":"not-a-list","steps":[{"label":"no-kind"}],'
            '"session_key":"' + ("s" * 20000) + '"}'
        )
        store.path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        # M16: finish_call preserves full changed_files_count before truncating list to 40
        call_many = store.start_call(tool="codex_run_task", model="gpt-test", reasoning_effort="high", sandbox="workspace-write", cwd=".", prompt="many files")
        rec_many = store.finish_call(
            call_many,
            status="completed",
            duration_ms=200,
            changed_files=[{"path": f"f{j}.py", "status": "M"} for j in range(45)],
            git_root="E:/repo",
        )
        self.assertEqual(rec_many["changed_files_count"], 45)
        self.assertEqual(len(rec_many["changed_files"]), 40)

        huge_quota = {"available": True, "plan_type": "plus", "blob": "q" * 40000}
        huge_defaults = {"default_model": "m" * 350000, "default_reasoning_effort": "high", "codex_exe": "codex"}
        snap = store.get_snapshot(limit=50, defaults=huge_defaults, quota=huge_quota)
        self.assertLessEqual(len(json.dumps(snap, ensure_ascii=False).encode("utf-8")), store.SNAPSHOT_BYTES)
        self.assertGreater(len(snap["history"]), 0)
        self.assertLessEqual(len(snap["stats"]["by_model"]), 25)
        self.assertTrue(snap["stats"]["by_model"][-1].get("is_other"))
        self.assertGreaterEqual(snap["stats"]["details_count"], 1)
        self.assertEqual(snap["stats"]["cancelled_count"], 1)
        self.assertEqual(snap["stats"]["failed_count"], 0)
        self.assertEqual(snap["history"][0]["changed_files_count"], 45)
        self.assertEqual(snap["history"][0]["git_root"], "E:/repo")
        bad_item = next(h for h in snap["history"] if h["call_id"] == "bad_rec")
        self.assertIsInstance(bad_item["changed_files"], list)
        self.assertIsInstance(bad_item["steps"], list)
        self.assertEqual(bad_item["duration_ms"], 0)
        self.assertIsNone(bad_item["token_usage"])
        # Verify CODEX_TELEMETRY_CONTENT=0 with missing step.kind does not crash
        store_hidden = TelemetryStore(data_dir=self.root)
        store_hidden.include_content = False
        snap_hidden = store_hidden.get_snapshot(limit=10)
        self.assertGreater(len(snap_hidden["history"]), 0)
        # H8: clear() raises on OS error instead of silently returning success and stops before deleting details
        with patch.object(Path, "write_text", side_effect=OSError("locked")):
            with self.assertRaises(RuntimeError):
                store.clear()
        self.assertGreaterEqual(len(store.details.persisted_ids()), 1)
