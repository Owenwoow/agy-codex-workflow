import html
import pathlib
import xml.etree.ElementTree as ET

OUT_DIR = pathlib.Path(__file__).resolve().parent
PREVIEW_DIR = OUT_DIR / "previews"

W, H = 1852, 1060

# Color tokens (matching the crisp engineering aesthetic)
STYLES = {
    "user":   {"fill": "#F5F6F8", "stroke": "#64748B", "title": "#0F172A", "sub": "#475569"},
    "agy":    {"fill": "#EEF5FF", "stroke": "#3B82F6", "title": "#1E3A8A", "sub": "#334155"},
    "codex":  {"fill": "#F4F0FF", "stroke": "#7C3AED", "title": "#4C1D95", "sub": "#475569"},
    "gate":   {"fill": "#FFFBEB", "stroke": "#D97706", "title": "#92400E", "sub": "#78350F"},
    "danger": {"fill": "#FEF2F2", "stroke": "#DC2626", "title": "#991B1B", "sub": "#475569"},
    "group":  {"fill": "#FAF8FF", "stroke": "#A78BFA", "title": "#5B21B6", "sub": "#64748B"},
    "card":   {"fill": "#F8FAFC", "stroke": "#CBD5E1", "title": "#0F172A", "sub": "#334155"},
}

# Boxes: id, x, y, w, h, kind, title, lines
BOXES = [
    ("n1",  36, 276, 160, 86, "user",  "① 提需求 / 建档",
     ["新项目先敲 /dev-init", "直接大白话说想法"]),
    ("n2", 212, 452, 164, 86, "agy",   "② /dev-ask 澄清",
     ["先查代码 · 一次问清", "只问不改 · 出任务单"]),
    ("n3a", 602, 174, 244, 86, "agy",  "③A /dev-task 单兵执行",
     ["Antigravity + research / browser", "独立分档完成 · 绝不调 Codex"]),
    ("n3p", 578, 578, 156, 76, "user", "③B 拍板定方案",
     ["看简明计划 + 验收标准", "拍板开工 · 存 ACTIVE.md"]),
    # Codex sub-boxes inside dashed group
    ("c1", 794, 382, 234, 60, "codex", "主力编码 / 重构 / 单测",
     ["Codex · gpt-6.2-sol (high)"]),
    ("c2", 794, 454, 234, 60, "codex", "超高难度 / 前端突破 / 升档",
     ["Codex · gpt-6.2-astra (high)"]),
    ("c3", 794, 526, 234, 60, "codex", "参考图 / 视觉配图",
     ["Codex · imagegen 落盘"]),
    # Review, Verify, Finish
    ("n5", 1098, 430, 164, 88, "codex", "⑤ /team-review 终审",
     ["Codex 只读审 diff", "≤5 条硬问题 + 安全检查"]),
    ("n6", 1304, 174, 178, 86, "agy",   "⑥ 验收与大白话交付",
     ["测试 + browser / remote-ops", "大白话汇报 + 模型明细"]),
    ("n7", 1666, 174, 150, 86, "user",  "⑦ 授权提交 & 收尾",
     ["你确认后 commit / push", "结束协作敲 /solo"]),
]

# Dashed container group for Codex execution
GROUPS = [
    ("grp_codex", 772, 344, 276, 258, "group",
     "④ Codex 后台执行（总指挥写详尽任务单）"),
]

# Diamonds (decision gates): id, x, y, w, h, title, sub
GATES = [
    ("g1",  236, 269, 116, 100, "需求清楚？", "明确 / 模糊"),
    ("g2",  408, 269, 120, 100, "要拉 Codex？", "单兵 / /team"),
    ("g3",  598, 424, 116, 100, "大档 / 核心？", "需拍板吗"),
    ("g4", 1122, 276, 116, 100, "终审通过？", "≤2 轮收敛"),
    ("g5", 1516, 167, 116, 100, "你验收通过？", "满意 / 返工"),
]

# Special multi-line panel: Handoff & Relay Zone
HANDOFF_PANEL = {
    "id": "n_handoff",
    "x": 1304, "y": 422, "w": 512, "h": 180,
    "title": "跨会话 / 断额度接力区（/dev-handoff · 双端同名）",
    "bullets": [
        ("什么时候用：", "要换新会话 · Antigravity 突发断额度 · 切到 Codex 独立续做"),
        ("统一断点单：", "~/.agents/handoffs/<项目名>/ACTIVE.md（不污染项目 Git）"),
        ("自动 + 手动：", "中/大任务里程碑自动刷新；平时随时敲 /dev-handoff 保存现场"),
        ("无缝切棒：", "Antigravity 断电 → 开 Codex 读 ACTIVE.md 续做；恢复后切回验收"),
    ],
}

# Orthogonal Edges: id, points [(x,y)...], color, dashed, label, label_pos (lx, ly), label_align
EDGES = [
    # 1 -> g1
    ("e1", [(196, 319), (236, 319)], "#475569", False, "", None, "middle"),
    # g1 -> g2 (clear)
    ("e2", [(352, 319), (408, 319)], "#16A34A", False, "清楚", (380, 307), "middle"),
    # g1 -> n2 (unclear)
    ("e3", [(294, 369), (294, 452)], "#D97706", False, "模糊 / 多条大需求", (302, 412), "start"),
    # n2 -> g2 (clarified)
    ("e4", [(376, 495), (468, 495), (468, 369)], "#16A34A", False, "出任务单", (424, 483), "middle"),
    # g2 -> n3a (solo default)
    ("e5", [(468, 269), (468, 217), (602, 217)], "#3B82F6", False, "默认单兵（不敲 /team）", (526, 205), "middle"),
    # g2 -> g3 (/team)
    ("e6", [(528, 319), (558, 319), (558, 474), (598, 474)], "#7C3AED", False, "敲 /team（重代码/攻坚/出图）", (566, 386), "start"),
    # g3 -> n3p (large task)
    ("e7", [(656, 524), (656, 578)], "#D97706", False, "是（大档）", (664, 553), "start"),
    # n3p -> grp_codex (approved)
    ("e8", [(734, 616), (754, 616), (754, 514), (772, 514)], "#16A34A", False, "拍板", (746, 566), "end"),
    # g3 -> grp_codex (medium direct)
    ("e9", [(714, 474), (772, 474)], "#16A34A", False, "否（中档）", (743, 462), "middle"),
    # Quota failover: grp_codex -> n3a (RED straight up!)
    ("e10", [(812, 344), (812, 260)], "#DC2626", False, "Codex 耗尽 → Antigravity 自动接管", (802, 304), "end"),
    # n3a -> n6 (solo to verify)
    ("e11", [(846, 217), (1304, 217)], "#475569", False, "单兵完成 → 进入验收", (1075, 205), "middle"),
    # grp_codex -> n5 (review)
    ("e12", [(1048, 474), (1098, 474)], "#7C3AED", False, "提交终审", (1073, 462), "middle"),
    # n5 -> g4
    ("e13", [(1180, 430), (1180, 376)], "#475569", False, "", None, "middle"),
    # g4 -> grp_codex (rework <= 2 rounds, RED)
    ("e14", [(1122, 326), (986, 326), (986, 344)], "#DC2626", False, "有 [确定] 问题：打回修复（≤2 轮）", (1046, 314), "middle"),
    # g4 -> n6 (pass, GREEN)
    ("e15", [(1238, 326), (1276, 326), (1276, 236), (1304, 236)], "#16A34A", False, "通过", (1260, 286), "end"),
    # n6 -> g5
    ("e16", [(1482, 217), (1516, 217)], "#475569", False, "", None, "middle"),
    # g5 -> n7 (accepted, GREEN)
    ("e17", [(1632, 217), (1666, 217)], "#16A34A", False, "通过", (1649, 205), "middle"),
    # g5 -> n1 (top dashed loopback: issue / requirement change)
    ("e18", [(1574, 167), (1574, 114), (116, 114), (116, 276)], "#2563EB", True,
     "⑥ 验收不通过 / 需求变更 → 回 ① 重新收敛或改派", (845, 102), "middle"),
    # n6 -> n_handoff (dashed relay connector)
    ("e19", [(1382, 260), (1382, 422)], "#2563EB", True,
     "存断点 / /dev-handoff", (1374, 376), "end"),
    # n_handoff -> n6 (resume back to AGY)
    ("e20", [(1442, 422), (1442, 260)], "#2563EB", True,
     "恢复后切回继续验收", (1452, 348), "start"),
]

# Bottom 3 summary cards (matching reference image layout)
BOTTOM_CARDS = [
    {
        "id": "card1", "x": 36, "y": 692, "w": 576, "h": 334,
        "title": "如果这样 → 我该做什么？（操作速查）",
        "rows": [
            ("平时普通问答 / 小改动", "直接聊，无需命令（默认纯 Antigravity，绝不偷调 Codex）"),
            ("想法模糊 / 一次多条大需求", "敲 /dev-ask → 一次问清出任务单，再选 /dev-task 或 /team"),
            ("明确任务 · 只用 Antigravity", "敲 /dev-task → 单兵分档直接做完并验收汇报"),
            ("重编码 / 攻坚 / 前端突破 / 出图", "敲 /team → 本会话持续协作；做完想退回单兵敲 /solo"),
            ("只做一次独立代码 / 安全二审", "随时敲 /team-review → 仅本次只读调 Codex 审查"),
            ("新项目缺测试与核心模块登记", "敲 /dev-init → 只补项目 AGENTS.md 与基础 .gitignore"),
            ("换会话 / 断额度要切到另一端", "敲 /dev-handoff（两端同名）→ 读 ACTIVE.md 无损接棒"),
        ],
    },
    {
        "id": "card2", "x": 636, "y": 692, "w": 636, "h": 334,
        "title": "分工与兜底判据（v1 核心规则）",
        "rows": [
            ("调研省额度", "大范围翻仓库统一用 Antigravity research 子代理，零占 Codex 额度"),
            ("详细派单权", "你只说大白话；Antigravity 当 Prompt Architect 写详尽任务单派给 Codex"),
            ("模型与升档", "主力 gpt-6.2-sol high；核心/超高难度/前端突破/受阻升档用 astra high"),
            ("Codex 断额度", "≤15% 自动提醒并收紧派活；耗尽由 Antigravity 自动接管，不中断业务"),
            ("AGY 断额度", "中/大任务里程碑自动预存 ACTIVE.md；突发断电直接开 Codex 无损续做"),
            ("安全与归口", "同仓库严格串行写 · 终审最多 2 轮 · Git 提交/推送统一由你授权执行"),
            ("大白话汇报", "交付先说你能感知的变化与待办；文件路径、测试与模型明细收在末节"),
        ],
    },
    {
        "id": "card3", "x": 1296, "y": 692, "w": 520, "h": 334,
        "title": "图例与版本记录",
        "legend": True,
    },
]


def build_svg() -> str:
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
        "<defs>",
        '  <style>',
        '    text { font-family: "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif; }',
        '  </style>',
    ]
    # Arrowhead markers per color
    colors = {"#475569", "#16A34A", "#D97706", "#3B82F6", "#7C3AED", "#DC2626", "#2563EB"}
    for c in sorted(colors):
        mid = "arr_" + c.lstrip("#")
        parts.append(
            f'  <marker id="{mid}" viewBox="0 0 10 10" refX="9" refY="5" '
            f'markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
            f'<path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="{c}"/></marker>'
        )
    parts.append("</defs>")

    # Background
    parts.append(f'<rect x="0" y="0" width="{W}" height="{H}" fill="#FFFFFF"/>')

    # Header
    parts.append(
        '<text x="36" y="46" font-size="24" font-weight="700" fill="#0F172A">'
        'Antigravity + Codex 双 Agent 开发工作流（v1）</text>'
    )
    parts.append(
        '<text x="36" y="72" font-size="13" fill="#64748B">'
        '实线 = 主流程   绿线 = 闸门通过   红线 = 打回返工 / 额度接管   蓝虚线 = 验收回流 / 跨端接力   '
        '菱形 = 决策闸门   默认纯 Antigravity 单兵，仅 /team 激活 Codex 协作</text>'
    )
    parts.append(f'<line x1="36" y1="84" x2="{W-36}" y2="84" stroke="#E2E8F0" stroke-width="1"/>')

    # Groups (dashed container)
    for gid, x, y, w, h, kind, title in GROUPS:
        st = STYLES[kind]
        parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" '
            f'fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.6" stroke-dasharray="6 4"/>'
        )
        parts.append(
            f'<text x="{x + w/2}" y="{y + 22}" text-anchor="middle" font-size="11.5" '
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
                f'<text x="{cx}" y="{y + 26}" text-anchor="middle" font-size="13.5" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            parts.append(
                f'<text x="{cx}" y="{y + 46}" text-anchor="middle" font-size="11.5" '
                f'fill="{st["sub"]}">{html.escape(lines[0])}</text>'
            )
        else:
            parts.append(
                f'<text x="{cx}" y="{y + 28}" text-anchor="middle" font-size="14" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            for idx, ln in enumerate(lines):
                parts.append(
                    f'<text x="{cx}" y="{y + 50 + idx * 18}" text-anchor="middle" font-size="11.5" '
                    f'fill="{st["sub"]}">{html.escape(ln)}</text>'
                )

    # Gates (Diamonds)
    for gid, x, y, w, h, title, sub in GATES:
        st = STYLES["gate"]
        cx, cy = x + w / 2, y + h / 2
        pts = f"{cx},{y} {x+w},{cy} {cx},{y+h} {x},{cy}"
        parts.append(
            f'<polygon points="{pts}" fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.6"/>'
        )
        parts.append(
            f'<text x="{cx}" y="{cy - 2}" text-anchor="middle" font-size="13" '
            f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
        )
        parts.append(
            f'<text x="{cx}" y="{cy + 16}" text-anchor="middle" font-size="11" '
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
        f'<text x="{hp["x"] + 18}" y="{hp["y"] + 28}" font-size="14" font-weight="700" '
        f'fill="{st["title"]}">{html.escape(hp["title"])}</text>'
    )
    parts.append(
        f'<line x1="{hp["x"] + 16}" y1="{hp["y"] + 39}" x2="{hp["x"] + hp["w"] - 16}" '
        f'y2="{hp["y"] + 39}" stroke="#FECACA" stroke-width="1"/>'
    )
    for idx, (k, v) in enumerate(hp["bullets"]):
        yy = hp["y"] + 65 + idx * 28
        parts.append(
            f'<text x="{hp["x"] + 18}" y="{yy}" font-size="12" fill="#334155">'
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
                f'<text x="{lx}" y="{ly}" text-anchor="{lalign}" font-size="11.5" '
                f'font-weight="600" fill="{color}">{html.escape(label)}</text>'
            )

    # Divider above bottom cards
    parts.append(f'<line x1="36" y1="674" x2="{W-36}" y2="674" stroke="#E2E8F0" stroke-width="1"/>')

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
                yy = y + 66 + idx * 38
                parts.append(
                    f'<text x="{x + 18}" y="{yy}" font-size="12" font-weight="700" fill="#1E3A8A">'
                    f'• {html.escape(k)}</text>'
                )
                parts.append(
                    f'<text x="{x + 30}" y="{yy + 16}" font-size="11.5" fill="#475569">'
                    f'{html.escape(v)}</text>'
                )
        else:
            # Left column: arrow legend
            lx1 = x + 22
            lx2 = x + 266
            arrow_items = [
                ("#475569", False, "主流程"),
                ("#16A34A", False, "闸门通过"),
                ("#DC2626", False, "打回返工 / 额度接管"),
                ("#2563EB", True,  "验收回流 / 跨端接力"),
            ]
            for idx, (c, dsh, txt) in enumerate(arrow_items):
                yy = y + 70 + idx * 32
                da = ' stroke-dasharray="5 3"' if dsh else ""
                mid = "arr_" + c.lstrip("#")
                parts.append(
                    f'<line x1="{lx1}" y1="{yy}" x2="{lx1 + 48}" y2="{yy}" '
                    f'stroke="{c}" stroke-width="2"{da} marker-end="url(#{mid})"/>'
                )
                parts.append(
                    f'<text x="{lx1 + 60}" y="{yy + 4}" font-size="12" fill="#334155">{txt}</text>'
                )
            # Right column: box legend
            box_items = [
                ("agy",    "Antigravity 主导（单兵/总指挥）"),
                ("codex",  "Codex 执行 / 终审 / 出图"),
                ("user",   "用户动作 / 拍板 / 授权"),
                ("danger", "断额度 / 换会话接力区"),
            ]
            for idx, (k, txt) in enumerate(box_items):
                yy = y + 58 + idx * 32
                bs = STYLES[k]
                parts.append(
                    f'<rect x="{lx2}" y="{yy}" width="32" height="20" rx="4" '
                    f'fill="{bs["fill"]}" stroke="{bs["stroke"]}" stroke-width="1.5"/>'
                )
                parts.append(
                    f'<text x="{lx2 + 42}" y="{yy + 14}" font-size="12" fill="#334155">{txt}</text>'
                )
            # Diamond legend item
            dy = y + 188
            bs = STYLES["gate"]
            parts.append(
                f'<polygon points="{lx2+16},{dy} {lx2+32},{dy+12} {lx2+16},{dy+24} {lx2},{dy+12}" '
                f'fill="{bs["fill"]}" stroke="{bs["stroke"]}" stroke-width="1.5"/>'
            )
            parts.append(
                f'<text x="{lx2 + 42}" y="{dy + 16}" font-size="12" fill="#334155">决策闸门（分叉判断）</text>'
            )
            # Version metadata block at bottom of Card 3
            parts.append(
                f'<line x1="{x + 16}" y1="{y + 226}" x2="{x + w - 16}" y2="{y + 226}" '
                f'stroke="#E2E8F0" stroke-width="1"/>'
            )
            notes = [
                "版本：v1（2026-12-08 初版落盘）",
                "定位：基于 Antigravity 2.0 + antigravity-codex-mcp 的单向编排与双端接力",
                "源文件：同目录 .drawio（支持 draw.io / VS Code / Obsidian 持续迭代 v2、v3）",
            ]
            for idx, nt in enumerate(notes):
                parts.append(
                    f'<text x="{x + 20}" y="{y + 252 + idx * 24}" font-size="11.5" fill="#475569">'
                    f'{html.escape(nt)}</text>'
                )

    parts.append("</svg>")
    return "\n".join(parts)


def build_drawio() -> str:
    mxfile = ET.Element("mxfile", host="app.diagrams.net", modified="2026-12-08T21:45:00.000Z",
                        agent="Antigravity", version="24.7.17", type="device")
    diagram = ET.SubElement(mxfile, "diagram", id="workflow-v1", name="Antigravity-Codex-v1")
    model = ET.SubElement(
        diagram, "mxGraphModel",
        dx="1422", dy="820", grid="1", gridSize="10", guides="1", tooltips="1",
        connect="1", arrows="1", fold="1", page="1", pageScale="1",
        pageWidth=str(W), pageHeight=str(H), math="0", shadow="0"
    )
    root = ET.SubElement(model, "root")
    ET.SubElement(root, "mxCell", id="0")
    ET.SubElement(root, "mxCell", id="1", parent="0")

    def add_vertex(cid, value, style, x, y, w, h):
        cell = ET.SubElement(root, "mxCell", id=cid, value=value, style=style, vertex="1", parent="1")
        ET.SubElement(cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h), **{"as": "geometry"})

    # Header text cells
    add_vertex(
        "hdr_title",
        "<b>Antigravity + Codex 双 Agent 开发工作流（v1）</b>",
        "text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;fontSize=22;fontColor=#0F172A;fontFamily=Microsoft YaHei;",
        36, 18, 900, 34,
    )
    add_vertex(
        "hdr_sub",
        "实线 = 主流程 ｜ 绿线 = 闸门通过 ｜ 红线 = 打回返工/额度接管 ｜ 蓝虚线 = 回流/跨端接力 ｜ 菱形 = 决策闸门（默认纯 Antigravity 单兵，仅 /team 激活 Codex）",
        "text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;fontSize=12;fontColor=#64748B;fontFamily=Microsoft YaHei;",
        36, 52, 1600, 24,
    )

    # Groups
    for gid, x, y, w, h, kind, title in GROUPS:
        st = STYLES[kind]
        style = (
            f"rounded=1;whiteSpace=wrap;html=1;dashed=1;dashPattern=6 4;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;"
            f"verticalAlign=top;spacingTop=6;fontSize=11;fontStyle=1;fontColor={st['title']};fontFamily=Microsoft YaHei;"
        )
        add_vertex(gid, title, style, x, y, w, h)

    # Boxes
    for bid, x, y, w, h, kind, title, lines in BOXES:
        st = STYLES[kind]
        val = f"<b>{title}</b><br/><font style='font-size:11px;color:{st['sub']}'>" + "<br/>".join(lines) + "</font>"
        style = (
            f"rounded=1;whiteSpace=wrap;html=1;arcSize=12;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;"
            f"fontSize=13;fontColor={st['title']};fontFamily=Microsoft YaHei;"
        )
        add_vertex(bid, val, style, x, y, w, h)

    # Gates
    for gid, x, y, w, h, title, sub in GATES:
        st = STYLES["gate"]
        val = f"<b>{title}</b><br/><font style='font-size:10px;color:{st['sub']}'>{sub}</font>"
        style = (
            f"rhombus;whiteSpace=wrap;html=1;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;"
            f"fontSize=12;fontColor={st['title']};fontFamily=Microsoft YaHei;"
        )
        add_vertex(gid, val, style, x, y, w, h)

    # Handoff panel
    hp = HANDOFF_PANEL
    st = STYLES["danger"]
    hp_html = (
        f"<b style='font-size:13px;color:{st['title']}'>{hp['title']}</b><hr style='border:0;border-top:1px solid #FECACA;margin:6px 0;'/>"
        + "<br/>".join(f"<b style='color:#991B1B'>{k}</b>{v}" for k, v in hp["bullets"])
    )
    add_vertex(
        hp["id"], hp_html,
        f"rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=12;arcSize=8;"
        f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;fontSize=11.5;fontColor=#334155;fontFamily=Microsoft YaHei;",
        hp["x"], hp["y"], hp["w"], hp["h"],
    )

    # Edges with explicit orthogonal waypoints so draw.io opens identically!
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

    # Bottom 3 cards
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
                "• <b>实线灰</b>：主流程 ｜ <b>实线绿</b>：闸门通过<br/>"
                "• <b>实线红</b>：打回返工 / Codex 耗尽自动接管<br/>"
                "• <b>蓝虚线</b>：验收回流 / 跨会话断电接力<br/>"
                "• <b>蓝框</b>：Antigravity 主导 ｜ <b>紫框</b>：Codex 执行/终审/出图<br/>"
                "• <b>灰框</b>：用户动作/拍板 ｜ <b>黄菱形</b>：决策闸门 ｜ <b>红框</b>：交接接力区<br/>"
                "<hr style='border:0;border-top:1px solid #E2E8F0;margin:8px 0;'/>"
                "<span style='color:#475569'>版本：v1（2026-12-08 初版落盘）<br/>"
                "源文件：同目录 .drawio（支持 draw.io / VS Code / Obsidian 持续迭代 v2、v3）</span>"
            )
        add_vertex(
            card["id"], body,
            f"rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=12;arcSize=6;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.4;fontSize=11.5;fontColor=#334155;fontFamily=Microsoft YaHei;",
            x, y, w, h,
        )

    ET.indent(mxfile, space="  ")
    return ET.tostring(mxfile, encoding="unicode", xml_declaration=True)


svg_text = build_svg()
drawio_text = build_drawio()

PREVIEW_DIR.mkdir(exist_ok=True)
drawio_path = OUT_DIR / "workflow.drawio"
svg_path = PREVIEW_DIR / "workflow.svg"
html_path = PREVIEW_DIR / "workflow.html"

drawio_path.write_text(drawio_text, encoding="utf-8")
svg_path.write_text(svg_text, encoding="utf-8")
html_path.write_text(
    f'<!doctype html><html><head><meta charset="utf-8">'
    f'<style>html,body{{margin:0;padding:0;background:#fff;overflow:hidden;}}</style>'
    f'</head><body>{svg_text}</body></html>',
    encoding="utf-8",
)
print("Generated:", drawio_path, drawio_path.stat().st_size, "bytes")
print("Generated:", html_path, html_path.stat().st_size, "bytes")
