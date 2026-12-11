---
title: Antigravity + Codex 双 Agent 开发工作流（v3 · All-in-One 插件与动态总控版）
version: v3
date: 2026-12-08
tags:
  - AI工作流
  - Antigravity
  - Codex
  - 双Agent
  - Plugin
  - MCPApp
---

# Antigravity + Codex 双 Agent 开发工作流（v3 · All-in-One 插件与动态总控版）

> 本页保留 v3 的设计说明。安装和使用请参阅[项目首页](../../../README.md)。

> **可视化流程图（v3）**：
> ![Antigravity + Codex 双 Agent 开发工作流（v3）](workflow.png)
>
> **可编辑源文件**：[workflow.drawio](workflow.drawio)（由 [build_diagram.py](build_diagram.py) 生成，可用 draw.io / diagrams.net / VS Code / Obsidian 插件直接编辑）
> **历史版本**：[v2 · 异源交叉审查版](../v2/README.md) · [v1 · 初版归档](../v1/README.md)

---

## 一、v3 文字工作流示意图（全局总览）

```text
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│                  All-in-One 插件总控层（agy-codex-workflow · 原生 Antigravity 风格）               │
│  ┌──────────────────────────────┐  ┌────────────────────────────┐  ┌─────────────────────────┐ │
│  │ AGY × Codex Manager (global) │  │ Codex Live (aux_pane)      │  │ 极简内联派发条 (card)    │ │
│  │ 动态策略调配 · 额度 · 历史    │  │ 并发切换 · 完整 Brief 抽屉  │  │ 聊天内联实时轮询         │ │
│  │ 模型源 · ACTIVE.md 断点总览   │  │ 类原生子代理步骤流 & 计划   │  │ call-details 懒加载      │ │
│  └──────────────┬───────────────┘  └─────────────▲──────────────┘  └────────────▲────────────┘ │
│                 │ 下发动态策略 (codex_get_workflow_policy)         上报实时事件与快照 │               │
└─────────────────┼────────────────────────────────┼──────────────────────────────┼──────────────┘
                  ▼                                │                              │
[① 提需求 / 建档] ──► <需求清楚？> ──(模糊/多条)──► [② /dev-ask 澄清] ──(出任务单)──┐
  (/dev-init)             │                                                       │
                       (清楚)                                                     ▼
                          └──────────────────────────────────────────────► <要拉 Codex？>
                                                                             │         │
                     ┌───────────────────────(默认纯单兵，不敲 /team)─────────┘         │
                     ▼                                                           (敲 /team)
        [③A /dev-task 纯单兵执行]                                                      ▼
        (AGY + research/browser)                                      [③B 读策略 & 拍板 + Git 护栏]
        (小改/文档/脚本 · 0 Codex 耗)                                  • 热读并发/水位/模型/Git 策略
                     │                                                • 大档拍板 + 写首个 ACTIVE.md
                     │          ▲ (Codex 耗尽 → AGY 自动接管)          • 主干软护栏 + 派发前只读快照
                     │          │                                     • 三档分工 + 多开三门禁
                     │   ┌──────┴────────────────────────────────┐                    │
                     │   │ ④ 执行引擎区（Prompt Architect 派单）   │◄───────────────────┘
                     │   │  • AGY 并行支线（文件零重叠才开）       │
                     │   │  • Codex sol (high) 主力编码/可多开≤2路 │
                     │   │  • Codex astra (high) 攻坚/禁默认双开   │
                     │   │  • imagegen / 隐形 Worktree (Phase 2)  │
                     │   └───────────────────┬───────────────────┘
                     │                       ▼
                     │                <高危 / 安全？>
                     │                 │          │
                     │        (否:常规免审)      (是:高危/核心/安全)
                     │                 │          ▼
                     │                 │   [⑤ /team-review 二审] ──(有[确定]问题 ≤2轮)──► 打回 ④ 修复
                     │                 │          │ (通过)
                     ▼                 ▼          ▼
        ┌───────────────────────────────────────────────────┐
        │ ⑥ 验收 & 异源交叉审（Antigravity 主导 · 0 Codex 耗）│ ◄──(双向接力)──► [跨会话 / 断额度接力区]
        │  • 本地单测 + browser / remote-ops 实测            │     /dev-handoff    ~/.agents/handoffs/
        │  • AGY 读 git diff 异源交叉审查（Gemini 审 GPT）    │                    <项目>/ACTIVE.md
        │  • 验收缓冲（Worktree 先不删）+ 大白话汇报与模型明细│                    (纯聊背景 /dev-background)
        └─────────────────────────┬─────────────────────────┘
                                  ▼
                           <你验收通过？> ──(不通过 / 需求变更)──► 回 ① 重新收敛或改派
                                  │ (通过)
                                  ▼
                     [⑦ 授权提交 & 清场收尾]
                      • 你确认后统一 git commit / push
                      • 确认清场临时 Worktree（0 残留）
                      • 退出协作敲 /solo（恢复纯单兵）
```

---

## 二、v3 对 v2 的核心升级

1. **收拢为唯一 All-in-One Antigravity Plugin（替代独立 `codex` MCP 配置）**：
   - 将全局门禁规则（`plugin/rules/AGENTS.md`）、全套单兵/协作斜杠技能（`plugin/skills/`）、内嵌升级版 Python MCP 通信引擎（`plugin/server/`）与原生 Antigravity 风格三入口 UI（`plugin/ui/`）统一打包进 [plugin/](../../../plugin/)，一键安装、一键启停。
2. **原生 Antigravity 风格三入口可视化 + 动态总控台（Control Plane）**：
   - 彻底移除旧粒子球与磨砂特效，100% 绑定 Antigravity 宿主 CSS 变量（自动适配浅/深色主题）：
     - **AGY × Codex Manager（`global`）**：6 大页签（概览 / **策略调配** / 调用历史 / **断点交接** / 模型源 / 系统与线程）；
     - **Codex Live（`aux_pane`）**：并发任务切换条、结构化 `[Orchestrated Task Brief]` 折叠抽屉（可切原始全文）、类原生子代理细粒度实时步骤流（含 `turn/plan/updated` 计划清单与单步明细展开）、只读 Git 分支与安全快照标识；
     - **对话极简内联派发条（`card.html`）**：默认 1–2 行折叠条，运行中轮询实时步骤至终态。
   - **动态策略热生效**：在 Manager「策略调配」中可随时调整并发上限、双线并行、双 Astra、多开额度水位、低水位阈值、协作倾向、默认模型/推理强度、Git 护栏/快照/Worktree 预置与内联卡开关，落盘 `${PLUGIN_DATA}/workflow-settings.json`，由 MCP 引擎与 `/team` 总指挥（`codex_get_workflow_policy`）实时读取生效。
3. **真实协议事件保真与懒加载存储**：
   - 直接按官方 `codex app-server` v2 Schema 解析 `commandExecution.commandActions`（`read`/`list`/`search`/命令退出码与输出）、`fileChange.changes`、`reasoning.summary` 与 `turn/plan/updated`，按 `item.id` 原地刷新步骤状态并过滤 `userMessage`/`hookPrompt` 噪音；
   - 列表快照保持轻量，完整 Prompt 与步骤明细按 `call_id` 持久化至 `${PLUGIN_DATA}/call-details/` 按需懒加载。
4. **明确「AGY vs Codex 三档分工中间值」、「Codex 多开三道门禁」与「Git 无感隔离/清场策略」**：
   - **三档分工**：小改/文档/测试/样式微调归 AGY；强耦合重编码单线派 Codex；仅文件 100% 不相交时开 AGY+Codex 双线并行；
   - **Codex 多开三门禁**：ROI 必要性（≥3–5 分钟、文件零重叠、默认上限 2 路）× 动态水位（默认双窗 ≥40% 才多开，15%–40% 锁单路）× 异构选模（优先 `sol×2` 或 `astra+sol`，默认禁止自动双 `astra`）；
   - **Git 安全网与两阶段清场**：Phase 1 已落地主干软护栏 + 派发前临时索引只读快照（不污染 `git stash list`）+ UI 只读分支感知；Phase 2 将在此基础上增量落地托管于 `~/.agents/worktrees/<repo>/<slug>` 的无感 Worktree 自动化引擎（验收缓冲保留 → 最终提交确认清场，0 残留分支与 Worktree）。

---

## 三、如果这样 → 我该做什么？（v3 操作速查）

| 如果遇到这种情况 | 我该做什么 | 背后发生了什么 |
| :--- | :--- | :--- |
| **平时问答 / 小改 1–2 个文件** | **直接聊，不用敲任何命令** | 默认纯 AGY 单兵模式，常驻门禁严禁偷调 Codex |
| **想法模糊 / 一次多条大需求** | 敲 **`/dev-ask <想法>`** | 只查代码一次问清，产出可执行任务单（不动代码） |
| **任务清楚，只让 AGY 自己做** | 敲 **`/dev-task`** | 纯 AGY 分档完成并验收；涉高危可手动 `/team-review` |
| **重编码 / 并行提速 / 前端突破** | 敲 **`/team <需求>`** | 激活协作态，热读 Manager 策略按分工与多开门禁派单 |
| **临时调整并发、水位、模型或 Git 开关** | 打开左侧 **AGY × Codex Manager** →「策略调配」 | 实时落盘 `${PLUGIN_DATA}/workflow-settings.json` 并热生效 |
| **看清派发 Prompt 与 Codex 实时步骤** | 看右侧 **Codex Live** 或对话极简内联条 | 展开结构化 Brief / 原始全文、实时计划清单与单步明细 |
| **高危/安全二审或审 AGY 代码** | 随时敲 **`/team-review`** | 仅本次只读调 Codex 深度二审（≤5 条硬问题） |
| **换会话 / 断额度要接着干** | 敲 **`/dev-handoff`**（双端同名） | 刷新 `~/.agents/handoffs/<项目>/ACTIVE.md` 并在 Manager 可视 |
| **只带背景开新会话，先不动手** | 敲 **`/dev-background`** | 直接输出可复制的背景开场白，不写任何文件 |
| **协作收尾，退回平时纯单兵** | 敲 **`/solo`**（或新开会话） | 立刻关闭 `/team` 协作态，恢复纯 Antigravity 单兵 |

---

## 四、安装与从旧独立配置平滑切换

使用仓库内置的一键脚本 [scripts/install_plugin.ps1](../../../scripts/install_plugin.ps1)（默认采用实体目录复制以兼容 Antigravity Windows 插件发现机制，支持 `-DryRun` 预览、全程自动备份旧配置到 `~/.gemini/config/backups/`）：

```powershell
# 1. 先预览将执行的安装与迁移操作（零修改）
powershell -ExecutionPolicy Bypass -File .\scripts\install_plugin.ps1 -DryRun -MigrateLegacy -SyncCodex

# 2. 确认无误后正式安装并替换旧独立 codex MCP 与松散配置
powershell -ExecutionPolicy Bypass -File .\scripts\install_plugin.ps1 -MigrateLegacy -SyncCodex

# 3. 后续修改源码/重新构建 UI 后同步更新插件
powershell -ExecutionPolicy Bypass -File .\scripts\install_plugin.ps1

# 如需卸载回滚
powershell -ExecutionPolicy Bypass -File .\scripts\install_plugin.ps1 -Uninstall
```

---

## 五、两期演进路线

- **Phase 1（当前已完成并安装生效）**：All-in-One 插件打包 + 原生风格三入口 UI + 动态总控调配面板 + 真实事件细粒度步骤流 + Prompt 全文懒加载 + 派发前只读 Git 快照 + `ACTIVE.md` 断点面板 + v3 协作规范与迁移脚本。
- **Phase 2（下一增量迭代）**：无感 Git Worktree 自动化建删引擎（含 Windows Junction 依赖复用）+ 侧边台/Manager 缓冲 Worktree 一键清理与回滚控件 + 侧边台快捷发消息按钮（`/team-review`、`/dev-handoff`）。
