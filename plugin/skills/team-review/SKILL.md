---
name: team-review
description: 独立代码终审器（只读）。显式调用 Codex 对当前未提交改动、指定分支或文件列表执行独立代码与安全审查（最多 5 条确定/建议问题，不报废话风格），随时可直接输入 /team-review 使用。
---

# /team-review：Codex 独立只读代码终审

用户显式调用 `/team-review`，即授权本次只读调用 Codex 对代码进行独立二审（不会把非协作会话永久切换成 `/team` 写协作模式；若本会话已在 `/team` 中则保持不变）。

## 执行步骤

1. **确认审查范围与目标**：
   - 若用户未指定范围，先运行 `git status --short` 和 `git diff --stat` 锁定当前未提交改动（或最近一次提交 `git diff HEAD~1..HEAD`）。
   - 若涉及登录、权限、用户输入拼接、Shell/SQL/路径构造、密钥或文件上传，开启安全核查条款。
2. **读取策略与检查额度**：
   - 调用 `codex_get_workflow_policy` 查看 `quota_zone`、`enable_astra_model` 与默认推荐模型（`default_sol_model` / `default_astra_model` / `default_reasoning_effort`）。
   - 若 `quota_zone == "exhausted"`，向用户说明并改由 Antigravity 按 [../team/references/review-prompt.md](../team/references/review-prompt.md) 亲自执行只读审查。
3. **组装自由 Markdown 审查 Prompt 并调用 `codex_ask`**：
   - 读取 [../team/references/review-prompt.md](../team/references/review-prompt.md)，填入本次审查范围、改动目标与是否启用安全核查，直接作为 `prompt` 传入 `codex_ask`：
     - 必传 `cwd` 与 `user_authorization: { trigger_kind: "slash_team_review", user_instruction_excerpt: "<逐字摘录用户触发 /team-review 或要求 Codex 审查的原话>" }`；
     - 模型默认统一用 `default_sol_model`（仅 `enable_astra_model == true` 且为核心/安全/并发终审时可用 `default_astra_model`），推理等级默认 `high`；
   - 同步调用一次 `codex_open_status` 方便在右侧边栏查看审查进度。
4. **输出结果（只审不擅自改代码）**：
   - 原样整理并呈现 Codex 的审查结论（最多 5 条，分 `[确定]` 与 `[建议]`），标明实际调用的模型、推理等级与 `thread_id`。
   - **默认只输出报告，不擅自修改代码**；若存在 `[确定]` 问题，在末尾询问用户是否立即修复（可由 Antigravity 单兵修或在 `/team` 中直接发给 Codex 修）。
