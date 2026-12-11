import html
import pathlib
import xml.etree.ElementTree as ET

OUT_DIR = pathlib.Path(__file__).resolve().parent
PREVIEW_DIR = OUT_DIR / "previews"

W, H = 1960, 1220

STYLES = {
    "user":   {"fill": "#F5F6F8", "stroke": "#64748B", "title": "#0F172A", "sub": "#475569"},
    "agy":    {"fill": "#EEF5FF", "stroke": "#3B82F6", "title": "#1E3A8A", "sub": "#334155"},
    "codex":  {"fill": "#F4F0FF", "stroke": "#7C3AED", "title": "#4C1D95", "sub": "#475569"},
    "ctrl":   {"fill": "#ECFDF5", "stroke": "#059669", "title": "#065F46", "sub": "#334155"},
    "gate":   {"fill": "#FFFBEB", "stroke": "#D97706", "title": "#92400E", "sub": "#78350F"},
    "danger": {"fill": "#FEF2F2", "stroke": "#DC2626", "title": "#991B1B", "sub": "#475569"},
    "group":  {"fill": "#FAF8FF", "stroke": "#A78BFA", "title": "#5B21B6", "sub": "#64748B"},
    "ctrlgrp":{"fill": "#F0FDFA", "stroke": "#0D9488", "title": "#115E59", "sub": "#475569"},
    "card":   {"fill": "#F8FAFC", "stroke": "#CBD5E1", "title": "#0F172A", "sub": "#334155"},
}

# Top All-in-One Control Plane Banner
CONTROL_GROUP = (
    "grp_ctrl", 36, 94, 1888, 100, "ctrlgrp",
    "All-in-One 插件总控层（agy-codex-workflow · 原生 Antigravity 视觉 · 策略下发 ▼ / 实时事件上行 ▲）",
)

CONTROL_BOXES = [
    ("cp1", 56, 122, 600, 60, "ctrl", "AGY × Codex Manager（左侧全局总控台）",
     ["动态调配：并发上限 / 双线并行 / 双 Astra / 水位阈值 / 默认模型 / Git 护栏 · 历史 & ACTIVE.md 断点"]),
    ("cp2", 680, 122, 600, 60, "ctrl", "Codex Live（右侧实时监控台）",
     ["并发任务切换 · [Orchestrated Task Brief] 完整抽屉 · 类原生子代理步骤流 & 实时计划 · 只读 Git 信息"]),
    ("cp3", 1304, 122, 600, 60, "ctrl", "极简内联派发条 + 底层保真引擎（${PLUGIN_DATA}）",
     ["聊天内联折叠条实时轮询 · codex_get_workflow_policy 热读 · call-details/ 懒加载 · 派发前临时索引 Git 快照"]),
]

GROUPS = [
    CONTROL_GROUP,
    ("grp_exec", 836, 376, 344, 304, "group",
     "④ 执行引擎区（Prompt Architect 派单 + 派发前快照）"),
]

BOXES = [
    *CONTROL_BOXES,
    ("n1",   36, 358, 156, 86, "user",  "① 提需求 / 建档",
     ["新项目先敲 /dev-init", "大白话说清目标"]),
    ("n2",  204, 520, 162, 86, "agy",   "② /dev-ask 澄清",
     ["先查代码 · 一次问清", "只问不改 · 出任务单"]),
    ("n3a", 574, 244, 252, 86, "agy",   "③A /dev-task 纯单兵执行",
     ["AGY + research / browser 独立完成", "小改 · 文档 · 脚本 · 绝不调 Codex"]),
    ("n3b", 560, 422, 236, 114, "agy",  "③B /team 读策略 & 拍板",
     ["热读 codex_get_workflow_policy", "大档出计划拍板 · 写 ACTIVE.md", "主干软护栏 · 三档分工 & 多开三门禁"]),
    ("c0",  854, 410, 308, 56, "agy",   "AGY 并行支线（文件零重叠才开）",
     ["文档 / 配置 / UI 壳子 / 辅助测试同步推进"]),
    ("c1",  854, 476, 308, 56, "codex", "主力编码 / 重构 / 单测（可多开）",
     ["Codex · sol (high) · 水位≥40% 最多 2 路"]),
    ("c2",  854, 542, 308, 56, "codex", "核心攻坚 / 前端突破 / 失败升档",
     ["Codex · astra (high)（默认禁双 astra）"]),
    ("c3",  854, 608, 308, 56, "codex", "视觉配图 / 隐形 Worktree 隔离",
     ["imagegen · Phase 2 托管 ~/.agents/worktrees/"]),
    ("n5", 1212, 552, 166, 86, "codex", "⑤ /team-review 二审",
     ["Codex 只读安全/逻辑审", "≤5 条硬问题 · 也可审 AGY"]),
    ("n6", 1432, 236, 202, 110, "agy",  "⑥ 验收 & 异源交叉审",
     ["本地单测 + browser / remote-ops", "AGY 读 diff 交叉审（0 Codex 耗）", "验收缓冲 · 大白话汇报 + 模型明细"]),
    ("n7", 1802, 241, 122, 100, "user", "⑦ 授权提交 & 清场",
     ["确认 commit / push", "确认清场 Worktree", "收尾敲 /solo"]),
]

GATES = [
    ("g1",     226, 351, 118, 100, "需求清楚？", "明确 / 模糊"),
    ("g2",     394, 351, 120, 100, "要拉 Codex？", "单兵 / /team"),
    ("g_risk", 1232, 404, 126, 98, "高危 / 安全？", "按风险分级审"),
    ("g5",     1662, 241, 114, 100, "你验收通过？", "满意 / 返工"),
]

HANDOFF_PANEL = {
    "id": "n_handoff",
    "x": 1432, "y": 468, "w": 492, "h": 212,
    "title": "跨会话 / 断额度接力区（/dev-handoff · Manager 断点页签可视）",
    "bullets": [
        ("什么时候用：", "要换新会话 · AGY 突发断额度 · 切到 Codex 独立续做"),
        ("统一断点单：", "~/.agents/handoffs/<项目名>/ACTIVE.md（不污染项目 Git）"),
        ("自动 + 可视：", "中/大任务里程碑自动刷新；Manager「断点交接」页签随时预览"),
        ("无缝切棒：", "AGY 断电 → 开 Codex 读 ACTIVE.md 续做；恢复后切回验收"),
        ("纯聊背景：", "只需带背景开新会话而不动手时，直接敲 /dev-background"),
    ],
}

EDGES = [
    ("e1",  [(192, 401), (226, 401)], "#475569", False, "", None, "middle"),
    ("e2",  [(344, 401), (394, 401)], "#16A34A", False, "清楚", (369, 389), "middle"),
    ("e3",  [(285, 451), (285, 520)], "#D97706", False, "模糊 / 多条大需求", (293, 488), "start"),
    ("e4",  [(366, 563), (454, 563), (454, 451)], "#16A34A", False, "出任务单", (412, 551), "middle"),
    ("e5",  [(454, 351), (454, 287), (574, 287)], "#3B82F6", False, "默认单兵（不敲 /team）", (496, 275), "middle"),
    ("e6",  [(514, 401), (538, 401), (538, 479), (560, 479)], "#7C3AED", False, "敲 /team", (534, 444), "end"),
    ("e7",  [(796, 479), (836, 479)], "#7C3AED", False, "派单", (816, 467), "middle"),
    # Quota failover: Codex -> Antigravity
    ("e10", [(880, 376), (880, 304), (826, 304)], "#DC2626", False, "Codex 耗尽 → AGY 自动接管", (888, 344), "start"),
    # Solo track -> verify
    ("e11", [(826, 268), (1432, 268)], "#475569", False, "单兵完成 → 进入验收（核心改动可手动 /team-review）", (1126, 256), "middle"),
    # Exec group -> Risk gate
    ("e12", [(1180, 453), (1232, 453)], "#7C3AED", False, "", None, "middle"),
    # Risk gate NO -> straight to AGY cross-review & verify
    ("e13", [(1295, 404), (1295, 294), (1432, 294)], "#16A34A", False, "否（常规：免 Codex 审）", (1287, 352), "end"),
    # Risk gate YES -> Codex /team-review
    ("e14", [(1295, 502), (1295, 552)], "#7C3AED", False, "是（高危/核心/安全）", (1303, 531), "start"),
    # Review fail -> rework loop below grp_exec
    ("e15", [(1295, 638), (1295, 712), (1008, 712), (1008, 680)], "#DC2626", False, "有 [确定] 问题：打回修复（≤2 轮）", (1152, 702), "middle"),
    # Review pass -> AGY verify
    ("e16", [(1378, 595), (1404, 595), (1404, 322), (1432, 322)], "#16A34A", False, "通过", (1396, 460), "end"),
    # Verify -> User Acceptance
    ("e17", [(1634, 291), (1662, 291)], "#475569", False, "", None, "middle"),
    # Accepted -> Git & Cleanup
    ("e18", [(1776, 291), (1802, 291)], "#16A34A", False, "通过", (1789, 279), "middle"),
    # Top loopback: acceptance failed / req changed (corridor y=220)
    ("e19", [(1719, 241), (1719, 220), (114, 220), (114, 358)], "#2563EB", True,
     "⑥ 验收不通过 / 需求变更 → 回 ① 重新收敛或改派", (916, 211), "middle"),
    # Handoff relay connectors
    ("e20", [(1542, 346), (1542, 468)], "#2563EB", True, "存断点 /dev-handoff", (1534, 412), "end"),
    ("e21", [(1594, 468), (1594, 346)], "#2563EB", True, "恢复后切回继续验收", (1602, 412), "start"),
]

BOTTOM_CARDS = [
    {
        "id": "card1", "x": 36, "y": 756, "w": 612, "h": 428,
        "title": "如果这样 → 我该做什么？（v3 操作速查）",
        "rows": [
            ("平时问答 / 小改 1–2 文件", "直接聊，无需命令（默认纯 AGY 单兵，门禁严禁偷调 Codex）"),
            ("想法模糊 / 多条大需求", "敲 /dev-ask → 只查代码一次问清，出任务单后再选单兵或 /team"),
            ("任务清楚 · 只用 AGY 单兵", "敲 /dev-task → 独立分档交付；涉高危可按需手动 /team-review"),
            ("重编码 / 并行提速 / 前端突破", "敲 /team → 热读总控台策略自动分工派单；收尾敲 /solo 退回单兵"),
            ("随时调整并发 / 水位 / 模型 / Git", "打开左侧 AGY × Codex Manager「策略调配」页签热改即生效"),
            ("实时盯盘 Prompt 与每步操作", "看右侧 Codex Live 边栏或聊天极简内联条（支持多路并发切换）"),
            ("换会话 / 断额度 / 只带背景", "接着干敲 /dev-handoff（ACTIVE.md）；纯开新话题聊敲 /dev-background"),
        ],
    },
    {
        "id": "card2", "x": 672, "y": 756, "w": 644, "h": 428,
        "title": "v3 核心机制：分工中间值 · 多开三门禁 · Git 无感安全网",
        "rows": [
            ("AGY vs Codex 分工中间值", "小改/文档/测试归 AGY；强耦合重逻辑单线 Codex；文件零重叠才双线并行"),
            ("多开门禁① · ROI 必要性", "<3 分钟或 ≤5 文件严禁多开；仅文件 100% 不相交且大块耗时才并行（软上限 2 路）"),
            ("多开门禁② · 动态额度水位", "双窗 ≥40% 放行多开；15%–40% 锁单路 Codex；≤15% 收紧；耗尽 AGY 自动接管"),
            ("多开门禁③ · 模型异构配对", "优先 sol×2 或 astra+sol 混编；默认禁止自动双 astra（需总控台显式开启）"),
            ("Git 安全网（Phase 1 已落地）", "主干软护栏防误改 main + 派发前临时索引只读快照（绝不污染 git stash list）"),
            ("无感 Worktree 与清场（Phase 2）", "外置托管 ~/.agents/worktrees/；合入后进入验收缓冲，最终提交确认一键清场 0 残留"),
            ("异源交叉审查与测试归口", "本地单测/浏览器与常规 diff 交叉审归 AGY（0 Codex 耗）；高危/安全才用 /team-review"),
        ],
    },
    {
        "id": "card3", "x": 1340, "y": 756, "w": 584, "h": 428,
        "title": "图例与 v3 对 v2 的核心升级（2026-12-08）",
        "legend": True,
    },
]


def build_svg() -> str:
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
        "<defs>",
        "  <style>",
        '    text { font-family: "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif; }',
        "  </style>",
    ]
    colors = {"#475569", "#16A34A", "#D97706", "#3B82F6", "#7C3AED", "#DC2626", "#2563EB", "#059669"}
    for c in sorted(colors):
        mid = "arr_" + c.lstrip("#")
        parts.append(
            f'  <marker id="{mid}" viewBox="0 0 10 10" refX="9" refY="5" '
            f'markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
            f'<path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="{c}"/></marker>'
        )
    parts.append("</defs>")
    parts.append(f'<rect x="0" y="0" width="{W}" height="{H}" fill="#FFFFFF"/>')

    # Header
    parts.append(
        '<text x="36" y="44" font-size="24" font-weight="700" fill="#0F172A">'
        "Antigravity + Codex 双 Agent 开发工作流（v3 · All-in-One 插件与动态总控版）</text>"
    )
    parts.append(
        '<text x="36" y="70" font-size="13" fill="#64748B">'
        "唯一插件打包 Rules + Skills + 内嵌 MCP + 原生风三入口 UI ｜ "
        "动态策略热生效（并发 / 水位 / 模型 / Git） ｜ "
        "双线并行 &amp; 多开三门禁 ｜ 常规交叉审归 AGY（0 Codex 耗）</text>"
    )
    parts.append(f'<line x1="36" y1="82" x2="{W-36}" y2="82" stroke="#E2E8F0" stroke-width="1"/>')

    # Groups
    for gid, x, y, w, h, kind, title in GROUPS:
        st = STYLES[kind]
        parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" '
            f'fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.6" stroke-dasharray="6 4"/>'
        )
        parts.append(
            f'<text x="{x + w/2}" y="{y + 20}" text-anchor="middle" font-size="12" '
            f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
        )

    # Boxes
    for bid, x, y, w, h, kind, title, lines in BOXES:
        st = STYLES[kind]
        parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" '
            f'fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.6"/>'
        )
        cx = x + w / 2
        if len(lines) == 1:
            parts.append(
                f'<text x="{cx}" y="{y + 24}" text-anchor="middle" font-size="13" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            parts.append(
                f'<text x="{cx}" y="{y + 44}" text-anchor="middle" font-size="11.2" '
                f'fill="{st["sub"]}">{html.escape(lines[0])}</text>'
            )
        elif len(lines) == 2:
            parts.append(
                f'<text x="{cx}" y="{y + 28}" text-anchor="middle" font-size="13.5" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            for idx, ln in enumerate(lines):
                parts.append(
                    f'<text x="{cx}" y="{y + 50 + idx * 18}" text-anchor="middle" font-size="11.3" '
                    f'fill="{st["sub"]}">{html.escape(ln)}</text>'
                )
        else:
            parts.append(
                f'<text x="{cx}" y="{y + 26}" text-anchor="middle" font-size="13.5" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            for idx, ln in enumerate(lines):
                parts.append(
                    f'<text x="{cx}" y="{y + 49 + idx * 20}" text-anchor="middle" font-size="11.2" '
                    f'fill="{st["sub"]}">{html.escape(ln)}</text>'
                )

    # Gates
    for gid, x, y, w, h, title, sub in GATES:
        st = STYLES["gate"]
        cx, cy = x + w / 2, y + h / 2
        pts = f"{cx},{y} {x+w},{cy} {cx},{y+h} {x},{cy}"
        parts.append(
            f'<polygon points="{pts}" fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.6"/>'
        )
        parts.append(
            f'<text x="{cx}" y="{cy - 2}" text-anchor="middle" font-size="12.8" '
            f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
        )
        parts.append(
            f'<text x="{cx}" y="{cy + 16}" text-anchor="middle" font-size="10.8" '
            f'fill="{st["sub"]}">{html.escape(sub)}</text>'
        )

    # Handoff Panel
    hp = HANDOFF_PANEL
    st = STYLES["danger"]
    parts.append(
        f'<rect x="{hp["x"]}" y="{hp["y"]}" width="{hp["w"]}" height="{hp["h"]}" rx="10" '
        f'fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.6"/>'
    )
    parts.append(
        f'<text x="{hp["x"] + 18}" y="{hp["y"] + 28}" font-size="13.5" font-weight="700" '
        f'fill="{st["title"]}">{html.escape(hp["title"])}</text>'
    )
    parts.append(
        f'<line x1="{hp["x"] + 16}" y1="{hp["y"] + 39}" x2="{hp["x"] + hp["w"] - 16}" '
        f'y2="{hp["y"] + 39}" stroke="#FECACA" stroke-width="1"/>'
    )
    for idx, (k, v) in enumerate(hp["bullets"]):
        yy = hp["y"] + 66 + idx * 30
        parts.append(
            f'<text x="{hp["x"] + 18}" y="{yy}" font-size="11.8" fill="#334155">'
            f'<tspan font-weight="700" fill="#991B1B">{html.escape(k)}</tspan>{html.escape(v)}</text>'
        )

    # Edges
    for eid, pts, color, dashed, label, lpos, lalign in EDGES:
        d = "M " + " L ".join(f"{px} {py}" for px, py in pts)
        dash_attr = ' stroke-dasharray="6 4"' if dashed else ""
        mid = "arr_" + color.lstrip("#")
        parts.append(
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.8"{dash_attr} '
            f'marker-end="url(#{mid})"/>'
        )
        if label and lpos:
            lx, ly = lpos
            parts.append(
                f'<text x="{lx}" y="{ly}" text-anchor="{lalign}" font-size="11.3" '
                f'font-weight="600" fill="{color}">{html.escape(label)}</text>'
            )

    parts.append(f'<line x1="36" y1="738" x2="{W-36}" y2="738" stroke="#E2E8F0" stroke-width="1"/>')

    # Bottom 3 Cards
    for card in BOTTOM_CARDS:
        x, y, w, h = card["x"], card["y"], card["w"], card["h"]
        st = STYLES["card"]
        parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" '
            f'fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.4"/>'
        )
        parts.append(
            f'<text x="{x + 18}" y="{y + 28}" font-size="14" font-weight="700" '
            f'fill="{st["title"]}">{html.escape(card["title"])}</text>'
        )
        parts.append(
            f'<line x1="{x + 16}" y1="{y + 39}" x2="{x + w - 16}" y2="{y + 39}" '
            f'stroke="#E2E8F0" stroke-width="1"/>'
        )
        if not card.get("legend"):
            for idx, (k, v) in enumerate(card["rows"]):
                yy = y + 66 + idx * 50
                parts.append(
                    f'<text x="{x + 18}" y="{yy}" font-size="12.2" font-weight="700" fill="#1E3A8A">'
                    f"• {html.escape(k)}</text>"
                )
                parts.append(
                    f'<text x="{x + 30}" y="{yy + 18}" font-size="11.5" fill="#475569">'
                    f"{html.escape(v)}</text>"
                )
        else:
            lx1 = x + 20
            lx2 = x + 266
            arrow_items = [
                ("#475569", False, "主流程"),
                ("#16A34A", False, "通过 / 免审直达"),
                ("#DC2626", False, "打回返工 / 额度接管"),
                ("#2563EB", True,  "验收回流 / 跨端接力"),
            ]
            for idx, (c, dsh, txt) in enumerate(arrow_items):
                yy = y + 66 + idx * 28
                da = ' stroke-dasharray="5 3"' if dsh else ""
                mid = "arr_" + c.lstrip("#")
                parts.append(
                    f'<line x1="{lx1}" y1="{yy}" x2="{lx1 + 44}" y2="{yy}" '
                    f'stroke="{c}" stroke-width="2"{da} marker-end="url(#{mid})"/>'
                )
                parts.append(
                    f'<text x="{lx1 + 54}" y="{yy + 4}" font-size="11.5" fill="#334155">{txt}</text>'
                )
            box_items = [
                ("ctrl",   "总控层（Manager / Live / 内联条）"),
                ("agy",    "Antigravity 主导（单兵/总指挥/交叉审）"),
                ("codex",  "Codex 执行 / 多开 / 高危二审 / 出图"),
                ("user",   "用户动作 / 拍板 / 授权提交清场"),
                ("danger", "断额度 / 换会话接力区"),
            ]
            for idx, (k, txt) in enumerate(box_items):
                yy = y + 54 + idx * 26
                bs = STYLES[k]
                parts.append(
                    f'<rect x="{lx2}" y="{yy}" width="26" height="16" rx="4" '
                    f'fill="{bs["fill"]}" stroke="{bs["stroke"]}" stroke-width="1.5"/>'
                )
                parts.append(
                    f'<text x="{lx2 + 34}" y="{yy + 12}" font-size="11.3" fill="#334155">{txt}</text>'
                )
            dy = y + 186
            bs = STYLES["gate"]
            parts.append(
                f'<polygon points="{lx2+13},{dy} {lx2+26},{dy+9} {lx2+13},{dy+18} {lx2},{dy+9}" '
                f'fill="{bs["fill"]}" stroke="{bs["stroke"]}" stroke-width="1.5"/>'
            )
            parts.append(
                f'<text x="{lx2 + 34}" y="{dy + 13}" font-size="11.3" fill="#334155">决策闸门（分叉判断）</text>'
            )
            parts.append(
                f'<line x1="{x + 16}" y1="{y + 216}" x2="{x + w - 16}" y2="{y + 216}" '
                f'stroke="#E2E8F0" stroke-width="1"/>'
            )
            parts.append(
                f'<text x="{x + 20}" y="{y + 240}" font-size="12.8" font-weight="700" fill="#0F172A">'
                f"v3 对 v2 的核心升级（All-in-One 插件化）</text>"
            )
            diffs = [
                "① 唯一插件统一打包 Rules + Skills + 内嵌 MCP + UI，替代旧独立配置",
                "② 原生 Antigravity 风格三入口（去粒子球）：Manager / Live / 内联条",
                "③ 新增「策略调配」页签：并发/水位/模型/Git 全动态热调，不再写死",
                "④ 真实协议细粒度步骤流 + Prompt 完整抽屉按需懒加载 + 断点总览",
                "⑤ 确立分工中间值、Codex 多开三门禁与派发前无侵入 Git 快照安全网",
                "⑥ Phase 2 预留：~/.agents/worktrees/ 无感并行隔离与提交确认清场",
                "⑦ 源文件：docs/diagrams/Antigravity-Codex-工作流-v3.drawio",
            ]
            for idx, nt in enumerate(diffs):
                parts.append(
                    f'<text x="{x + 20}" y="{y + 266 + idx * 23}" font-size="11.3" fill="#475569">'
                    f"{html.escape(nt)}</text>"
                )

    parts.append("</svg>")
    return "\n".join(parts)


def build_drawio() -> str:
    mxfile = ET.Element(
        "mxfile", host="app.diagrams.net", modified="2026-12-08T23:35:00.000Z",
        agent="Antigravity", version="24.7.17", type="device",
    )
    diagram = ET.SubElement(mxfile, "diagram", id="workflow-v3", name="Antigravity-Codex-v3")
    model = ET.SubElement(
        diagram, "mxGraphModel",
        dx="1422", dy="820", grid="1", gridSize="10", guides="1", tooltips="1",
        connect="1", arrows="1", fold="1", page="1", pageScale="1",
        pageWidth=str(W), pageHeight=str(H), math="0", shadow="0",
    )
    root = ET.SubElement(model, "root")
    ET.SubElement(root, "mxCell", id="0")
    ET.SubElement(root, "mxCell", id="1", parent="0")

    def add_vertex(cid, value, style, x, y, w, h):
        cell = ET.SubElement(root, "mxCell", id=cid, value=value, style=style, vertex="1", parent="1")
        ET.SubElement(cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h), **{"as": "geometry"})

    add_vertex(
        "hdr_title",
        "<b>Antigravity + Codex 双 Agent 开发工作流（v3 · All-in-One 插件与动态总控版）</b>",
        "text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;fontSize=22;fontColor=#0F172A;fontFamily=Microsoft YaHei;",
        36, 16, 1280, 34,
    )
    add_vertex(
        "hdr_sub",
        "唯一插件打包 Rules + Skills + 内嵌 MCP + 原生风三入口 UI ｜ 动态策略热生效（并发/水位/模型/Git） ｜ 双线并行 & 多开三门禁 ｜ 常规交叉审归 AGY（0 Codex 耗）",
        "text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;fontSize=12;fontColor=#64748B;fontFamily=Microsoft YaHei;",
        36, 50, 1860, 24,
    )

    for gid, x, y, w, h, kind, title in GROUPS:
        st = STYLES[kind]
        style = (
            f"rounded=1;whiteSpace=wrap;html=1;dashed=1;dashPattern=6 4;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;"
            f"verticalAlign=top;spacingTop=6;fontSize=11.5;fontStyle=1;fontColor={st['title']};fontFamily=Microsoft YaHei;"
        )
        add_vertex(gid, title, style, x, y, w, h)

    for bid, x, y, w, h, kind, title, lines in BOXES:
        st = STYLES[kind]
        val = f"<b>{title}</b><br/><font style='font-size:11px;color:{st['sub']}'>" + "<br/>".join(lines) + "</font>"
        style = (
            f"rounded=1;whiteSpace=wrap;html=1;arcSize=12;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;"
            f"fontSize=13;fontColor={st['title']};fontFamily=Microsoft YaHei;"
        )
        add_vertex(bid, val, style, x, y, w, h)

    for gid, x, y, w, h, title, sub in GATES:
        st = STYLES["gate"]
        val = f"<b>{title}</b><br/><font style='font-size:10px;color:{st['sub']}'>{sub}</font>"
        style = (
            f"rhombus;whiteSpace=wrap;html=1;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;"
            f"fontSize=12;fontColor={st['title']};fontFamily=Microsoft YaHei;"
        )
        add_vertex(gid, val, style, x, y, w, h)

    hp = HANDOFF_PANEL
    st = STYLES["danger"]
    hp_html = (
        f"<b style='font-size:13px;color:{st['title']}'>{hp['title']}</b>"
        f"<hr style='border:0;border-top:1px solid #FECACA;margin:6px 0;'/>"
        + "<br/>".join(f"<b style='color:#991B1B'>{k}</b>{v}" for k, v in hp["bullets"])
    )
    add_vertex(
        hp["id"], hp_html,
        f"rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=12;arcSize=8;"
        f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;fontSize=11.5;fontColor=#334155;fontFamily=Microsoft YaHei;",
        hp["x"], hp["y"], hp["w"], hp["h"],
    )

    for eid, pts, color, dashed, label, lpos, lalign in EDGES:
        dash_str = "dashed=1;dashPattern=6 4;" if dashed else ""
        style = (
            f"edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;"
            f"strokeColor={color};strokeWidth=1.8;{dash_str}endArrow=classic;endFill=1;"
            f"fontSize=11;fontStyle=1;fontColor={color};fontFamily=Microsoft YaHei;labelBackgroundColor=#FFFFFF;"
        )
        cell = ET.SubElement(root, "mxCell", id=eid, value=label, style=style, edge="1", parent="1")
        geom = ET.SubElement(cell, "mxGeometry", relative="1", **{"as": "geometry"})
        ET.SubElement(geom, "mxPoint", x=str(pts[0][0]), y=str(pts[0][1]), **{"as": "sourcePoint"})
        ET.SubElement(geom, "mxPoint", x=str(pts[-1][0]), y=str(pts[-1][1]), **{"as": "targetPoint"})
        if len(pts) > 2:
            arr = ET.SubElement(geom, "Array", **{"as": "points"})
            for px, py in pts[1:-1]:
                ET.SubElement(arr, "mxPoint", x=str(px), y=str(py))

    for card in BOTTOM_CARDS:
        x, y, w, h = card["x"], card["y"], card["w"], card["h"]
        st = STYLES["card"]
        if not card.get("legend"):
            body = (
                f"<b style='font-size:13px;color:{st['title']}'>{card['title']}</b>"
                f"<hr style='border:0;border-top:1px solid #E2E8F0;margin:6px 0;'/>"
                + "<br/>".join(
                    f"<b style='color:#1E3A8A'>• {k}：</b><span style='color:#475569'>{v}</span>"
                    for k, v in card["rows"]
                )
            )
        else:
            body = (
                f"<b style='font-size:13px;color:{st['title']}'>{card['title']}</b>"
                f"<hr style='border:0;border-top:1px solid #E2E8F0;margin:6px 0;'/>"
                "• <b>绿青框</b>：总控层（Manager / Live / 内联条） ｜ <b>蓝框</b>：AGY 主导<br/>"
                "• <b>紫框</b>：Codex 执行/多开/二审 ｜ <b>灰框</b>：用户动作 ｜ <b>黄菱形</b>：闸门 ｜ <b>红框</b>：接力区<br/>"
                "• <b>实线灰</b>：主流程 ｜ <b>绿线</b>：通过/免审 ｜ <b>红线</b>：返工/额度接管 ｜ <b>蓝虚线</b>：回流/接力<br/>"
                "<hr style='border:0;border-top:1px solid #E2E8F0;margin:6px 0;'/>"
                "<b>v3 对 v2 的核心升级（All-in-One 插件化）</b><br/>"
                "<span style='color:#475569'>"
                "① 唯一插件打包 Rules + Skills + 内嵌 MCP + UI，替代旧独立配置<br/>"
                "② 原生 Antigravity 风格三入口（去粒子球）：Manager / Live / 内联条<br/>"
                "③ 新增「策略调配」页签：并发/水位/模型/Git 全动态热调，不再写死<br/>"
                "④ 真实协议细粒度步骤流 + Prompt 完整抽屉懒加载 + 断点总览<br/>"
                "⑤ 确立分工中间值、Codex 多开三门禁与派发前无侵入 Git 快照安全网<br/>"
                "⑥ Phase 2 预留：~/.agents/worktrees/ 无感并行隔离与提交确认清场</span>"
            )
        add_vertex(
            card["id"], body,
            f"rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=12;arcSize=6;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.4;fontSize=11.5;fontColor=#334155;fontFamily=Microsoft YaHei;",
            x, y, w, h,
        )

    ET.indent(mxfile, space="  ")
    return ET.tostring(mxfile, encoding="unicode", xml_declaration=True)


def main() -> None:
    svg_text = build_svg()
    drawio_text = build_drawio()

    PREVIEW_DIR.mkdir(exist_ok=True)
    drawio_path = OUT_DIR / "workflow.drawio"
    html_path = PREVIEW_DIR / "workflow.html"
    drawio_path.write_text(drawio_text, encoding="utf-8")
    html_path.write_text(
        f'<!doctype html><html><head><meta charset="utf-8">'
        f"<style>html,body{{margin:0;padding:0;background:#fff;overflow:hidden;}}</style>"
        f"</head><body>{svg_text}</body></html>",
        encoding="utf-8",
    )
    print("Generated:", drawio_path, drawio_path.stat().st_size, "bytes")
    print("Preview HTML:", html_path)


if __name__ == "__main__":
    main()
