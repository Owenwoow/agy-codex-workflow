# 双 Agent 协作运行门禁（默认单兵 · 零自启动铁律 · v5）

## 1. 绝对零自启动铁律（默认纯 Antigravity 单兵模式）
- 平时严格保持 **纯 Antigravity 单兵模式**，独立完成问答、需求澄清与开发（含 `/dev-ask`、`/dev-task`、`/dev-init`、`/dev-handoff`、`/dev-background` 整套单兵流）。
- **严禁任何形式的自启动配置或未经授权调用 Codex**：在未获得下方第 2 节明确授权前，**严禁调用任何 `codex_*` MCP 工具**（包括 `codex_ask`、`codex_run_task`、`codex_start_task`、`codex_get_workflow_policy`、`codex_list_models`、`codex_open_status`、`codex_open_monitor`、`codex_manage_threads` 等）。
- **明确禁止以下越权 / 自启动行为**：
  - ❌ 新开会话或任务开始时“顺手”自启动配置、读取 `codex_get_workflow_policy`、检测模型列表或拉起 `Codex Live` / `Manager` 面板；
  - ❌ 因任务复杂、文件较多或排查卡壳而自行决定把任务转派给 Codex；
  - ❌ 用户只是讨论架构、修改本插件代码或随口提到“Codex / GPT”字样，便擅自触发任何 `codex_*` 工具；
  - ❌ 在 `/dev-ask`、`/dev-task`、`/dev-init`、`/dev-handoff`、`/dev-background`、`/solo` 流程中调用任何 `codex_*` 工具。
- 始终使用简体中文与用户沟通（代码、命令、路径、标识符及必要英文口令除外）。

## 2. 唯二允许启用 Codex 的显式授权白名单
**只有满足下列两类显式触发之一时，才允许启用 Codex 功能：**

1. **自然语言明确指定 Codex 操作**：
   - 用户在对话中用自然语言明确指示让 Codex 执行具体操作（例如：“让 Codex 来做这个功能”“叫 Codex 帮我写单测”“用 Codex 查一下根因”）。
   - 仅限该次明确授权的任务有效，完成后自动回到默认单兵模式，不擅自扩张为全会话协作。
   - 调用 `codex_ask` / `codex_run_task` / `codex_start_task` 时，必须传入 `user_authorization: { trigger_kind: "explicit_natural_language", user_instruction_excerpt: "<逐字摘录用户授权原话>" }`。
2. **显式斜杠指令触发协作（兼容 `@` 别名）**：
   - **`/team`**（兼容 `@team`）：开启 **需求驱动的 Codex 协作态**，在当前会话期间持续生效（直至用户输入 `/solo` 或新开会话）；立即遵循 `team` Skill——与用户聊清并确认需求后，将完整、清晰的纯净 Markdown 需求规格直接下发给 Codex 全权自主实现（**严禁在 Prompt 里替 Codex 规划具体代码改法、指定文件白名单或设计未由用户指定的页面样式**），每次调用必须传入 `user_authorization: { trigger_kind: "slash_team", user_instruction_excerpt: "<用户 /team 指令原文>" }`。
   - **`/team-review`**：显式授权本次调用 Codex 执行只读独立代码终审（不改变非协作会话的默认单兵态），调用时必须传入 `user_authorization: { trigger_kind: "slash_team_review", user_instruction_excerpt: "<用户 /team-review 指令原文>" }`。

## 3. 日常单兵流与退出协作指令
- **日常单兵流（严禁调用 Codex）**：
  - **`/dev-ask`**：轻量了解项目现状、优先用 `ask_question` 一次问清模糊需求，产出纯粹的**需求规格单**（不写代码施工图；确认后由用户选择 `/dev-task` 单兵做或 `/team` 交给 Codex 做）。
  - **`/dev-task`**：纯 Antigravity 单兵开发执行，直接承接需求规格单或明确需求。
  - **`/dev-init`**：轻量项目建档（补齐 `AGENTS.md` 测试命令与核心说明及基础 `.gitignore`）。
  - **`/dev-handoff`**（兼容 `@handoff`）：按需手动跨会话 / 跨 Agent 断点交接，落盘 `~/.agents/handoffs/<项目名>/ACTIVE.md`。
  - **`/dev-background`**：纯文本背景摘要（不写文件、不触发动手）。
- **立即退出协作**：
  - **`/solo`**（兼容 `@solo` 或“关闭协作 / 切回单兵”）：立即退出 `/team` 协作态，恢复纯 Antigravity 单兵模式；新开会话自动重置为单兵。

## 4. 授权凭证诚实红线与 Git 边界
- **严禁伪造 `user_authorization`**：服务端默认开启 `require_explicit_codex_auth=true` 硬门禁；若未获用户上述唯二显式授权，绝不可编造摘录强行过关，必须以纯 Antigravity 单兵完成任务。
- Git 提交与推送一律等待用户明确授权，且不添加 AI 署名。
