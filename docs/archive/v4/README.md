---
title: Antigravity + Codex 双 Agent 开发控制流（v4 · 显式授权锁 & 结构化派单闭环）
version: v4
date: 2026-12-09
tags:
  - AI工作流
  - Antigravity
  - Codex
  - 双Agent
  - Plugin
  - BriefGate
  - ExplicitAuth
---

# Antigravity + Codex 双 Agent 开发控制流（v4 · 显式授权锁 & 结构化派单闭环）

> 本页保留 v4 的设计说明。安装和使用请参阅[项目首页](../../../README.md)。

> **可视化控制流程图（v4）**：
> ![Antigravity + Codex 双 Agent 开发控制流（v4）](workflow.png)
>
> **可编辑源文件**：[workflow.drawio](workflow.drawio)（由 [build_diagram.py](build_diagram.py) 一键生成 `.drawio` 与 2x 高清 `.png`）
> **历史版本**：[v3 · All-in-One 动态总控版](../v3/README.md) · [v2 · 异源交叉审查版](../v2/README.md) · [v1 · 初版归档](../v1/README.md)

---

## 一、v4 对 v3 的两大核心升级

### 1. 绝对零自启动：四层显式用户授权防线（`require_explicit_codex_auth = true`）
彻底杜绝“未经要求就自启动配置或私自调用 Codex”的越权行为，确立**唯二显式授权白名单**：
- **白名单 ①（自然语言明确指定）**：用户在对话中用自然语言明确指示让 Codex 操作（如“让 Codex 来改/查 X”），仅该次任务生效，完成后自动回到纯 Antigravity 单兵模式；
- **白名单 ②（显式指令触发）**：用户显式输入 `/team`（含 `@team`，持续至 `/solo` 或新开会话）或 `/team-review`（仅本次只读二审）。

四层纵深锁死：
1. **常驻规则锁**（[plugin/rules/AGENTS.md](../../../plugin/rules/AGENTS.md)）：明确禁止新开会话自启动配置、主动探活、读策略、开面板或顺手派单给 Codex；
2. **全工具描述硬警告**（[plugin/server/run_server.py](../../../plugin/server/run_server.py)）：全部 8 个模型可见 `codex_*` 工具描述前置 `[EXPLICIT USER AUTHORIZATION ONLY — NEVER AUTO-CALL OR AUTO-START]`；
3. **服务端协议硬拦截**（v4 的 `plugin/server/codex_mcp/brief_guard.py`）：`codex_ask` / `codex_run_task` / `codex_start_task` 默认强制校验 `user_authorization: { trigger_kind, user_instruction_excerpt }`，未传、非法类型或填入“auto/自启动/默认”等占位词立刻以 `[Auth Gate Blocked]` 拒单（零子进程启动、零 Codex 额度消耗）；
4. **UI 授权来源溯源**：在 `Codex Live`、内联卡与历史详情中展示授权来源徽章（`/team 授权`、`自然语言授权`、`/team-review`），悬停即可查看触发原话摘录。

### 2. 控制者与转达者硬闭环：协议 A 结构化 Brief + 自动编译可读 Markdown + 事后 Scope 越界审计
- **两段编译（`/dev-ask` → `/team`）**：`/dev-ask` 优先使用 `ask_question` 交互点选锁定「已定取舍、已排除方案、用户红线与明确不做」；进入 `/team` 后由 AGY 先摸底代码，再填写结构化 `brief`（同线程返工填 `rework_brief`，只读终审填 `review_brief`）。
- **Pre-flight 质检（`brief_guard`）**：默认 `brief_gate_mode="strict"` 禁止新建/返工写任务裸传笼统 `prompt`，实盘核验 `code_anchors` 路径存在于工作区，拦截无理由全库通配 Scope 与空泛占位符；不通过立刻打回 AGY 补查代码（0 Codex 额度浪费）。
- **底层 JSON · 展示 100% 可读**：通过质检后，Server 自动编译成排版工整的中文可读 Markdown `[Orchestrated Task Brief]`（自动编号 `[AC-1]..[AC-N]`、自动注入 Git 分支、已有未提交文件保护红线、冲突熔断规则与逐条 AC 对账回执），你和 Codex 看到的永远是清晰可读的 Markdown Prompt。
- **派前人工确认放进设置**：可在 **AGY × Codex Manager → 策略与设置 → 授权与派单门禁** 随时切换 `brief_confirm_mode`（`off` / `large_only` 默认 / `always`）。
- **冲突熔断与事后越界审计**：Codex 遇代码与规格冲突必须立刻停下回报 `受阻熔断`；任务完成后 Server 自动比对真实 `changed_files` 与白/黑名单产出 `scope_audit`，命中越界或禁改文件在返回结果与 UI 中标红告警，并用 `rework_brief.scope_correction` 精准清理。

---

## 二、Manager「授权与派单门禁」新增动态策略项

| 配置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `require_explicit_codex_auth` | `true` | 强制要求携带 `user_authorization` 凭证，严禁自启动或私自调用 Codex |
| `brief_gate_mode` | `strict` | `strict`（拦截裸 prompt 与缺项）/ `warn`（告警放行）/ `off`（关闭） |
| `brief_confirm_mode` | `large_only` | `off`（自动直派）/ `large_only`（大档派前确认）/ `always`（每次写任务确认） |
| `brief_verify_anchor_paths` | `true` | 派发前实盘核验 `brief.code_anchors` 现有文件路径真实存在 |
| `brief_audit_scope_delta` | `true` | 写任务结束后自动比对 `changed_files` 与 `allowed_paths` / `forbidden_paths` |
