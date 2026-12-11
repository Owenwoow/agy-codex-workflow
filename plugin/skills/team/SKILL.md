---
name: team
description: Antigravity + Codex 需求驱动协作入口（v5 极简版）。用户输入 /team 激活本会话协作态（直至 /solo 或新开会话）。Antigravity 负责把需求聊清确认并转成纯净完整的 Markdown 需求规格直接下发给 Codex；代码改哪里、架构怎么写与页面样式全权交由 Codex 自主决策实现；完成后由 Antigravity 客观验收并大白话汇报。
---

# /team：需求驱动的 Codex 协作派发（v5 极简版）

**准入铁律**：仅当用户**显式输入 `/team`（或 `@team`）**，或**用自然语言明确指示让 Codex 操作**时，才允许激活本流程；平时严禁自启动配置或私自调用任何 `codex_*` 工具。

**核心分工**：
- **你（Antigravity）**：需求把关人 + 需求编写者 + 客观验收人。
- **Codex**：全权自主的工程实现者（自己探索仓库、自己决定改哪些文件、自己设计代码架构与页面样式、自己跑验证）。

---

## 1. 进门读策略 & 轻量安全检查

1. **读取总控策略**：先调用 `codex_get_workflow_policy`，读取当前设置与实时额度：
   - **模型选择**：默认统一使用 `default_sol_model` 与 `default_reasoning_effort`；仅当 `enable_astra_model == true` 且遇到超高难度/核心重构或升档重试时才选用 `default_astra_model`（绝不盲猜不存在的模型 ID）。
   - **额度兜底**：若 `quota_zone == "exhausted"`，立即告知用户并直接切由 Antigravity 单兵接管；若 `quota_zone == "low"`，简短提醒剩余额度较低并确认是否继续派 Codex。
2. **主分支软提醒**：若在 Git 仓库中，快速查一次 `git branch --show-current` 与 `git status --short`（**绝不擅自 stash/checkout/覆盖用户未提交改动**）。若 `git_main_branch_guard == true` 且当前在 `main`/`master`，开工前简短问一句是否先切新分支。
3. **拉起实时监控台**：本会话首次向 Codex 派活前，调用一次 `codex_open_status`（传 `project` 或 `session_key`）打开右侧 **`Codex Live`** 边栏。

---

## 2. 确认需求无歧义（确认即直发，不二次打断）

- 若刚走完 `/dev-ask` 且用户已经确认了需求规格单 → **直接进入第 3 步下发给 Codex**，不再重复弹窗或二次确认；
- 若用户直接输入 `/team <需求>` 且目标已非常清楚 → **直接进入第 3 步下发**；
- 若需求仍然模糊、有关键歧义 → 先用 1 轮简明问答（优先 `ask_question`）和用户聊清并确认，确认无误后立刻下发。

---

## 3. 编写纯净的 Markdown 需求 Prompt 下发给 Codex

进入 `/team` 后，写代码/改页面的需求默认全部交由 Codex 完成（不再搞三档分流、双线并行或多开三门禁）。

### 写作规范（纯净需求正文）
直接传入自由 Markdown `prompt`（服务端会自动附加克制的 Git 安全与自主实现尾注，**无需**手写系统守则，也**不要**自己拼 `[AGY-Codex Runtime Context]`）：
- **首行**：`# 需求：<清晰的一句话标题>`（供 `Codex Live` 与任务记录提取干净标题）
- **正文包含 4 块自然可读的 Markdown**：
  1. `## 背景与目标`（要解决什么问题、期望达到的业务价值）
  2. `## 详细功能与交互行为`（把讨论确认的所有功能点、操作流、业务规则、异常/空状态表现 100% 无损写全）
  3. `## 明确约束与不做项`（用户已拍板的取舍、排除的做法、明确不做的范围；若用户本人明确提过视觉/布局偏好，原样写在这里）
  4. `## 验收标准`（用户视角可观察到的效果与达标条件）

### 三不写红线（严禁替 Codex 微操）
- ❌ **不写代码改法与施工步骤**：不替 Codex 设计函数/类拆分、状态管理写法或“第一步改 A 函数、第二步改 B 文件”。
- ❌ **不锁文件范围与代码锚点**：不指定具体要改哪几个文件（若用户原话点名了某个页面或入口，只作一句背景线索而非范围限制）。
- ❌ **不替 Codex 设计页面样式**：不擅自规定配色、间距、圆角、排版等视觉细节；**仅当用户本人明确提出了视觉/样式要求时，才原样转达用户原话**。

### 调用参数与大需求处理
- **显式授权凭证（每次必传）**：
  - `/team` 会话：`user_authorization: { trigger_kind: "slash_team", user_instruction_excerpt: "<用户触发 /team 的原话摘录>" }`
  - 自然语言点名 Codex：`user_authorization: { trigger_kind: "explicit_natural_language", user_instruction_excerpt: "<用户明确要求 Codex 的原话摘录>" }`
- **防超时与串行写**：短任务用 `codex_run_task`，预计 > 2 分钟的完整实现直接用 `codex_start_task` 并通过 `codex_task_status(job_id=..., wait_sec=120)` 轮询至终态。Codex 运行写任务期间，Antigravity **绝不同时修改该仓库任何文件**。
- **超大需求处理**：连贯大功能优先整包一次派给 Codex 自主规划；仅当需要用户中途看效果拍板，或用户一次给出多条彼此独立的需求时，按**业务阶段**逐个派发（绝不按源码文件硬拆）。同一功能迭代复用同一 `session_key` / `thread_id`。

---

## 4. 客观验收、自然返工与大白话汇报

1. **三步客观验收（只验结果与硬伤，绝不当代码风格警察）**：
   - **工作区与 Diff 核查**：检查 `changed_files` / `diff_stat` 与 `git status --short`——确认未破坏开工前用户未提交改动、未擅自 commit；浏览 `git diff` **只抓硬伤**（漏做需求、明显逻辑 Bug、兼容破坏、安全漏洞），**严禁挑剔代码风格、文件拆法、命名或主观审美**。
   - **按风险补测**：核对 Codex 跑过的验证命令与结果（若 Codex 刚在同一工作区跑完且绿灯无新改动，不机械重复跑耗时很久的同一套大测试，重点补跨端/构建验证）；涉前端界面可按需用内置浏览器 / `browser-bridge` 实测主流程无报错、交互通畅。
   - **逐项核对需求**：对照需求规格单逐条核实完整度。
2. **自然返工与 2 轮止损**：
   - 发现硬伤、漏需求或测试失败 → 复用原 `thread_id` / `session_key` 直接发简短自由 Markdown，只写清「**实测报错/现象 + 期望的业务效果 + 需要复测什么**」（依然不教 Codex 怎么改代码！）。
   - 返工链路中，Antigravity **不亲自下场改同一模块代码**（避免把 Codex 线程上下文搞脏）。
   - 同一问题最多返工 **2 轮**；第 2 轮仍未收敛立刻停手向用户如实汇报现状与阻碍（若 `enable_astra_model == true` 且当前用 Sol，可询问用户是否升档 Astra 重试一次）。
3. **大白话交付汇报**：
   - 读取并按 [references/final-report.md](./references/final-report.md) 输出：正文用大白话说明业务变化、做了什么、是否需要用户确认提交；文件清单、验证结果及实际使用的引擎/模型/推理强度/`thread_id` 统一放在末尾「技术细节」。
   - 如用户需要跨会话续作，提示可随时输入 `/dev-handoff` 保存 `ACTIVE.md`；如涉及高危/核心逻辑且想多一层把关，可提示输入 `/team-review`。
   - **Git 边界**：绝不擅自 `git commit` 或 `git push`，统一等待用户明确授权。
