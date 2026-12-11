---
title: Antigravity + Codex 双 Agent 研发控制流（v5 · 极简需求驱动版）
version: v5
date: 2026-12-10
tags:
  - AI工作流
  - Antigravity
  - Codex
  - 双Agent
  - Plugin
  - RequirementDriven
  - ExplicitAuth
---

# Antigravity + Codex 双 Agent 研发控制流（v5 · 极简需求驱动版）

> **可视化控制流程图（v5）**
>
> ![Antigravity + Codex 双 Agent 研发控制流（v5）](workflow.png)
>
> [可编辑源文件](workflow.drawio) · [流程图生成脚本](../../scripts/build_workflow_diagram.py) · [v1–v4 历史归档](../archive/README.md)

---

## 一、v5 核心重构：从“过度微操的施工图”回归“需求驱动的自主协作”

1. **清晰的职责分工（彻底砍掉流程税）**
   - **`/dev-ask`**：只聊清楚需求、确认无误，产出**纯粹的需求规格单**（背景目标、详细功能与交互、业务规则与异常边界、用户硬偏好、明确不做、验收标准），不写代码步骤、不划文件范围。
   - **`/dev-task`**：决定由 Antigravity 单兵独立完成（0 Codex 额度，严禁自启动）。
   - **`/team`**：决定派给 Codex 执行的极简入口——需求确认无误即直接整理为纯净 Markdown 需求 Prompt 下发给 Codex；**严守“三不写”红线**（不写代码改法步骤、不锁文件范围白名单、不设计未由用户指定的页面样式），将仓库探索、架构设计与视觉样式完整交还给 Codex 自主发挥。
   - **客观验收 3 步**：Codex 完成后，Antigravity 核对未提交保护与 diff 硬伤（漏需求、逻辑 Bug、安全/兼容破坏），不当代码风格警察；返工同线程直接反馈“实测现象 + 期望业务效果”（≤2 轮止损），最后大白话交付。

2. **四层零自启动显式授权锁完整保留，服务端瘦身 86%**
   - 将 1,232 行 `brief_guard.py` 重构为 ~160 行 [dispatch_guard.py](../../plugin/server/codex_mcp/dispatch_guard.py)，彻底删除 `brief` / `rework_brief` / `review_brief` JSON 表单、磁盘路径验真与事后 Scope 越界审计。
   - 保留 `require_explicit_codex_auth`（默认 `true`）四层防自启动防线，只做极薄防空话/反占位底线校验。
   - **`display_prompt` 与 `wire_prompt` 严格分离**：行内卡、`Codex Live` 和任务历史展示 100% 纯净的 Markdown 需求原文；仅在发给 Codex 的 `wire_prompt` 末尾幂等附加克制的 `[AGY-Codex Runtime Context]` 尾注（首轮 5 行含开工授权豁免、Git 分支与未提交保护、自主决策权限与禁止擅自 commit；同线程返工 2 行）。
   - 同步更新 [Codex 协作规则模板](../../codex/AGENTS-collab-sections.md) 第 8 节，确保 Codex 收到尾注后直接自主设计并开工，不再反问确认。

3. **控制台与 `Codex Live` 体验全面减负升级**
   - **策略与设置**：删除 11 项旧版多开/三档/施工图/Worktree 摆设开关，5 大类收敛为 **4 大直观分类**（模型与调度 / 安全与 Git / 面板与显示 / 会话与模型源）；新增**模型下拉快速点选**、**中文化策略摘要**与**一键恢复默认**。
   - **总览页**：去掉过时的 `双线并行` / `双 Astra` 徽章，右上策略卡内置高频直达控件——**Astra 开关**与**默认推理强度切换**。
   - **`Codex Live` 与详情**：Prompt 抽屉默认使用原生 `MarkdownView` 渲染需求原文（可切原文复制）、`callTitle()` 智能清洗 `# ` 标题、`snap <hash>` 升级为可点击复制胶囊、侧边栏顶栏新增手动刷新按钮。
