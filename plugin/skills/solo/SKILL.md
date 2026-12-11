---
name: solo
description: 立即退出 Antigravity + Codex 双 Agent 协作态，切回纯 Antigravity 单兵模式并禁止主动调用任何 codex_* MCP 工具。
---

# /solo：退出双 Agent 协作态

用户已显式要求退出双 Agent 协作模式。

立即执行以下动作：
1. 本会话立刻切回 **纯 Antigravity 单兵模式**；后续严禁自启动配置或主动调用任何 `codex_*` MCP 工具，直至用户再次用自然语言明确要求让 Codex 操作，或显式输入 `/team` / `/team-review`。
2. 若当前正有未收尾的中/大协作任务且用户后续可能换窗口接续，简短提醒一句“如需保存断点可输入 `/dev-handoff`”，不要擅自执行额外操作。
3. 用一句话简洁确认已切回纯 Antigravity 单兵模式，然后继续响应用户的其他内容（如有）。
