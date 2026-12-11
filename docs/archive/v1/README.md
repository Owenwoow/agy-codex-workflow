---
title: Antigravity + Codex 双 Agent 开发工作流（v1）
version: v1
date: 2026-12-08
tags:
  - AI工作流
  - Antigravity
  - Codex
  - 双Agent
---

# Antigravity + Codex 双 Agent 开发工作流（v1）

> 本页保留 v1 的设计说明。安装和使用请参阅[项目首页](../../../README.md)。

> **可视化流程图**：
> ![Antigravity + Codex 双 Agent 开发工作流（v1）](workflow.png)
>
> **可编辑源文件**：[workflow.drawio](workflow.drawio)（可用 draw.io 桌面端、diagrams.net、VS Code Draw.io 插件或 Obsidian Draw.io 插件直接编辑，后续迭代另存为 `v2`、`v3`）。

---

## 一、如果这样 → 我该做什么？（日常决策速查）

| 如果遇到这种情况 | 我该做什么 | 背后发生了什么 |
| :--- | :--- | :--- |
| **平时普通问答、查资料、改 1–2 个文件** | **直接聊，不用敲任何命令** | 默认纯 Antigravity 单兵模式，门禁规则禁止主动调 Codex |
| **新项目 / 老项目缺测试命令与核心模块登记** | 敲 **`/dev-init`** | 只补齐项目根目录 `AGENTS.md`（测试命令 + 核心模块）与基础 `.gitignore` |
| **想法还模糊 / 含“等、之类” / 一次多条大需求** | 敲 **`/dev-ask <想法>`** | 只查代码、一次问清，产出通用可执行任务单（不改代码） |
| **任务清楚，只想让 Antigravity 自己顺利做完** | 敲 **`/dev-task`**（或 `/dev-ask` 后回 `/dev-task 开工`） | 纯 Antigravity 单兵按小/中/大档执行、本地/浏览器验收、大白话汇报，绝不调 Codex |
| **重编码 / 复杂算法 / 前端突破 / 需要画参考图** | 敲 **`/team <需求>`** | 激活本会话双 Agent 协作态；Antigravity 当 Prompt Architect 写详尽任务单派给 Codex 串行执行 |
| **大任务/核心模块出了计划** | 核对后回 **“拍板 / 开工”** | 拍板前不写代码；拍板后自动存首个断点 `ACTIVE.md` 再派发 |
| **单独想对当前改动做一次代码/安全二审** | 随时敲 **`/team-review`** | 仅本次显式调 Codex 只读审查（≤5 条 `[确定]/[建议]` 问题），不永久开启 `/team` |
| **协作做完，想退回平时纯单兵状态** | 敲 **`/solo`**（或新开会话） | 立刻退出 `/team` 协作态，恢复纯 Antigravity 单兵 |
| **要换会话 / 额度紧张 / 要切到 Codex 窗口续做** | 敲 **`/dev-handoff`**（两端同名） | 覆写 `~/.agents/handoffs/<项目名>/ACTIVE.md` 并给出可一键粘贴的接手话术 |

---

## 二、核心分工与异常兜底（v1 规则）

1. **三引擎专长路由（`/team` 模式下）**
   - **大范围只读调研**：Antigravity 原生 `research` 子代理（**零消耗 Codex 额度**）。
   - **Prompt Architect 详细派单**：你只说大白话；Antigravity 摸清代码后撰写高密度 `[Orchestrated Task Brief]`（含文件路径、参考写法、分步规格、边界条件与自测命令）派给 Codex。
   - **常规编码 / 重构 / 单测 / 独立终审**：Codex `gpt-6.2-sol` (`high`)。
   - **超高难度 / 核心模块 / 前端突破 / `sol` 受阻升档重派**：Codex `gpt-6.2-astra` (`high`)。
   - **参考图 / 视觉配图**：Codex `imagegen` 生成并落盘返回路径。
   - **实测与运维衔接**：Web 页面验收走 Antigravity `browser` / `browser-bridge`；Linux 远端运维走 `remote-ops`。

2. **工程安全与交付底线**
   - **串行写入**：Codex 写代码期间 Antigravity 绝不并发改同一仓库；长任务异步轮询；首次派活自动打开右侧 `Codex Status` 进度面板。
   - **终审闭环**：大档/核心/安全改动必走独立终审，只强制修复 `[确定]` 问题，最多 2 轮止损。
   - **Git 归口**：Codex 子任务不擅自 `commit` / `push`；最终验收后由你明确授权再统一提交。
   - **大白话汇报**：先说你能感知的变化、做了什么、要不要你动手；文件清单、测试与模型调用明细收在末节。

3. **双端额度耗尽自动/无损接力**
   - **Codex 额度不足**：派活前读取 `~/.gemini/config/codex-mcp-quota-cache.json`；5h 或 7 天剩余 ≤15% 自动提醒并收紧派活；耗尽或报限额错误时**自动由 Antigravity 全权接管剩余步骤**，不中断业务。
   - **Antigravity 突发断额度**：中/大任务在关键里程碑自动刷新 `~/.agents/handoffs/<项目名>/ACTIVE.md`；断电后直接开 Codex 窗口读该文件无损续做，恢复后再切回 Antigravity 验收。

---

## 三、本机配置文件索引

| 模块 | 本机路径 |
| :--- | :--- |
| Antigravity 全局门禁 | `~/.gemini/config/rules/dual-agent-gate.md` |
| 单兵研发流 Skills | `~/.gemini/config/skills/{dev-ask,dev-task,dev-init,dev-handoff}/SKILL.md` |
| 双 Agent 协作 Skills | `~/.gemini/config/skills/{team,team-review,solo}/SKILL.md` |
| `/team` 参考模板 | `~/.gemini/config/skills/team/references/{task-brief,review-prompt,final-report,plan-template}.md` |
| Codex 全局规则 | `~/.codex/AGENTS.md`（第 8–9 节：被调度模式 + 交接接力） |
| Codex 同名交接技能 | `~/.codex/skills/dev-handoff/SKILL.md` |
| 共享断点交接目录 | `~/.agents/handoffs/<项目名>/ACTIVE.md` |
| 本地 Codex MCP 桥 | `antigravity-codex-mcp/run_server.py` |

---

## 四、版本迭代记录（Changelog）

### v1（2026-12-08）
- 从旧版 Claude Code 迁移体系彻底重构为原生 Antigravity 2.0 + `antigravity-codex-mcp` 架构；
- 确立“默认纯 Antigravity 单兵，仅显式 `/team` 激活 Codex”门禁；
- 保留 `/dev-ask` → `/dev-task`（纯单兵）与 `/dev-init`、`/dev-handoff` 日常习惯，同时支持 `/dev-ask` 无缝转 `/team` 双 Agent 开工；
- 引入 Prompt Architect 详尽派单契约、模型分档（`sol high` / `astra high` / `imagegen`）、失败升档重派、Codex 额度自动降级与双端 `ACTIVE.md` 断点接力；
- 归档并清理历史 Claude Code 旧技能与 `config.toml` 失效路径。

### v2（2026-12-08 已迭代）
- 升级为 **异源交叉审查 + 按风险分级二审**（测试与常规交叉审归 Antigravity，高危/安全或审 AGY 代码才触发 `/team-review`），详见：[Antigravity-Codex-工作流-v2.md](../v2/README.md)。
