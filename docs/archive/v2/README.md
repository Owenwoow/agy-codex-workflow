---
title: Antigravity + Codex 双 Agent 开发工作流（v2 · 异源交叉审查版）
version: v2
date: 2026-12-08
tags:
  - AI工作流
  - Antigravity
  - Codex
  - 双Agent
---

# Antigravity + Codex 双 Agent 开发工作流（v2 · 异源交叉审查版）

> 本页保留 v2 的设计说明。安装和使用请参阅[项目首页](../../../README.md)。

> **可视化流程图（v2）**：
> ![Antigravity + Codex 双 Agent 开发工作流（v2）](workflow.png)
>
> **可编辑源文件**：[workflow.drawio](workflow.drawio)（可用 draw.io、diagrams.net、VS Code / Obsidian 插件或已接入的官方 `drawio` MCP 直接迭代 `v3`）。
> **历史版本**：[Antigravity-Codex-工作流-v1.md](../v1/README.md)

---

## 一、v2 对 v1 的核心升级（为什么改）

1. **测试与常规审查统一归 Antigravity（省 70%+ 无效 Codex 审查 Token）**：
   - 本地单测、构建、`browser` / `browser-bridge` 页面实测与 `remote-ops` 远端验证，统一由 Antigravity 执行，不消耗 Codex 额度。
   - `/team` 模式下 Codex 写完**常规中/大档代码**后，不再默认派 Codex 自己审自己，而是由 **Antigravity（Gemini）直接读 `git diff` 做异源交叉审查**（0 额外 Codex Token，且天然避开同源模型盲区）。
2. **新增「高危 / 安全？」决策闸门，按风险分级启用 `/team-review`**：
   - **小改动 / 普通中档**：免独立 CR，Antigravity 核对改动范围并跑验证即可交付。
   - **大档常规业务（Codex 写）**：Antigravity 读 `git diff` 交叉审 + 本地复验，直通交付。
   - **高危 / 核心模块 / 鉴权安全 / 复杂并发，或单兵 `/dev-task` 写了核心代码想找异源复核**：才按需触发 **`/team-review`**，由 Codex 执行只读安全/逻辑二审（≤5 条硬问题，≤2 轮收敛）。

---

## 二、如果这样 → 我该做什么？（v2 操作速查）

| 如果遇到这种情况 | 我该做什么 | 背后发生了什么 |
| :--- | :--- | :--- |
| **平时普通问答、查资料、改 1–2 个文件** | **直接聊，不用敲任何命令** | 默认纯 Antigravity 单兵模式，门禁规则禁止主动调 Codex |
| **新项目 / 老项目缺测试命令与核心模块登记** | 敲 **`/dev-init`** | 只补齐项目根目录 `AGENTS.md`（测试命令 + 核心模块）与基础 `.gitignore` |
| **想法还模糊 / 含“等、之类” / 一次多条大需求** | 敲 **`/dev-ask <想法>`** | 只查代码、一次问清，产出通用可执行任务单（不改代码） |
| **任务清楚，只想让 Antigravity 自己顺利做完** | 敲 **`/dev-task`** | 纯 Antigravity 单兵分档完成并验收；涉核心/安全可在汇报后按需手动 `/team-review` |
| **重编码 / 复杂算法 / 前端突破 / 需要画参考图** | 敲 **`/team <需求>`** | 激活本会话双 Agent 协作态；Antigravity 当 Prompt Architect 写详尽任务单派给 Codex 串行执行 |
| **大任务/核心模块出了计划** | 核对后回 **“拍板 / 开工”** | 拍板前不写代码；拍板后自动存首个断点 `ACTIVE.md` 再派发 |
| **高危/安全改动，或想给 Antigravity 代码做异源二审** | 随时敲 **`/team-review`** | 仅本次显式调 Codex 只读深度审查（≤5 条 `[确定]/[建议]` 问题），不永久开启 `/team` |
| **协作做完，想退回平时纯单兵状态** | 敲 **`/solo`**（或新开会话） | 立刻退出 `/team` 协作态，恢复纯 Antigravity 单兵 |
| **要换会话 / 额度紧张 / 要切到 Codex 窗口续做** | 敲 **`/dev-handoff`**（两端同名） | 覆写 `~/.agents/handoffs/<项目名>/ACTIVE.md` 并给出可一键粘贴的接手话术 |

---

## 三、测试、审查与异常兜底判据（v2 规则）

| 场景 | 测试与验收 | Code Review 策略 | 额外 Codex Token |
| :--- | :--- | :--- | :--- |
| **小改动 / 普通中档** | Antigravity 跑测试/浏览器 | **免独立 CR**（核对 `diff_stat` 即可） | **0** |
| **`/team` 常规大档（Codex 写）** | Codex 自测 + Antigravity 本地复验 | **Antigravity 读 `git diff` 异源交叉审**（Gemini 审 GPT） | **0** |
| **高危/核心/鉴权安全，或审 AGY 单兵代码** | 双方测试 + 针对性验证 | **`/team-review`** Codex 只读安全/逻辑二审（≤2 轮） | 仅高危按需花 |

- **三引擎专长路由**：大范围只读调研 → Antigravity `research`（零占 Codex 额度）；主力编码/重构/单测 → Codex `gpt-6.2-sol high`；核心模块/超高难度/前端突破/受阻升档 → Codex `gpt-6.2-astra high`；参考图/配图 → Codex `imagegen`。
- **额度兜底与断电接力**：
  - Codex 5h 或 7d 剩余 ≤15% 自动收紧派活；耗尽时 **Antigravity 自动接管剩余步骤**，不中断业务。
  - Antigravity 在中/大任务关键里程碑自动刷新 `~/.agents/handoffs/<项目名>/ACTIVE.md`；突发断电直接开 Codex 读该文件无损续做，恢复后再切回 Antigravity 验收。
- **工程底线**：同仓库严格串行写 · 首次派活自动开右侧 `Codex Status` · Git 提交/推送统一由你授权 · 交付大白话在前，文件路径、测试与模型调用明细收在末节。

---

## 四、本机配置文件索引

| 模块 | 本机路径 |
| :--- | :--- |
| Antigravity 全局门禁 | `~/.gemini/config/rules/dual-agent-gate.md` |
| 单兵研发流 Skills | `~/.gemini/config/skills/{dev-ask,dev-task,dev-init,dev-handoff}/SKILL.md` |
| 双 Agent 协作 Skills | `~/.gemini/config/skills/{team,team-review,solo}/SKILL.md` |
| `/team` 参考模板 | `~/.gemini/config/skills/team/references/{task-brief,review-prompt,final-report,plan-template}.md` |
| Antigravity MCP 配置 | `~/.gemini/config/mcp_config.json`（含 `codex` 与官方 `drawio`） |
| Codex 全局规则与配置 | `~/.codex/AGENTS.md`（第 8–9 节） · `~/.codex/config.toml`（含官方 `drawio`） |
| Codex 同名交接技能 | `~/.codex/skills/dev-handoff/SKILL.md` |
| 共享断点交接目录 | `~/.agents/handoffs/<项目名>/ACTIVE.md` |

---

## 五、版本迭代记录（Changelog）

- **v1（2026-12-08）**：完成从旧 Claude Code 体系到 Antigravity 2.0 + `antigravity-codex-mcp` 的重构，确立默认单兵门禁、`dev-*` 与 `team*` 双轨、Prompt Architect 派单、额度降级与 `ACTIVE.md` 双端接力。详见 [Antigravity-Codex-工作流-v1.md](../v1/README.md)。
- **v2（2026-12-08，当前版本）**：
  - 引入「高危 / 安全？」决策闸门，消除常规任务默认必审的冗余开销；
  - 将测试验收与常规代码交叉审查（Gemini 审 GPT）明确归口 Antigravity（0 额外 Codex Token）；
  - `/team-review` 聚焦高危/核心/安全二审以及单兵 Antigravity 代码的异源交叉审查；
  - Antigravity 与 Codex 双端同步接入官方 `drawio` MCP（`https://mcp.draw.io/mcp`）。
- **v3（待迭代）**：*按后续实战反馈继续演进。*
