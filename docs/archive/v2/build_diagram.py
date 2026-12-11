import html
import pathlib
import xml.etree.ElementTree as ET

OUT_DIR = pathlib.Path(__file__).resolve().parent
PREVIEW_DIR = OUT_DIR / "previews"

W, H = 1852, 1060

STYLES = {
    "user":   {"fill": "#F5F6F8", "stroke": "#64748B", "title": "#0F172A", "sub": "#475569"},
    "agy":    {"fill": "#EEF5FF", "stroke": "#3B82F6", "title": "#1E3A8A", "sub": "#334155"},
    "codex":  {"fill": "#F4F0FF", "stroke": "#7C3AED", "title": "#4C1D95", "sub": "#475569"},
    "gate":   {"fill": "#FFFBEB", "stroke": "#D97706", "title": "#92400E", "sub": "#78350F"},
    "danger": {"fill": "#FEF2F2", "stroke": "#DC2626", "title": "#991B1B", "sub": "#475569"},
    "group":  {"fill": "#FAF8FF", "stroke": "#A78BFA", "title": "#5B21B6", "sub": "#64748B"},
    "card":   {"fill": "#F8FAFC", "stroke": "#CBD5E1", "title": "#0F172A", "sub": "#334155"},
}

BOXES = [
    ("n1",   36, 276, 160, 86, "user",  "① 提需求 / 建档",
     ["新项目先敲 /dev-init", "直接大白话说想法"]),
    ("n2",  212, 452, 164, 86, "agy",   "② /dev-ask 澄清",
     ["先查代码 · 一次问清", "只问不改 · 出任务单"]),
    ("n3a", 602, 174, 244, 86, "agy",   "③A /dev-task 单兵执行",
     ["Antigravity + research / browser", "独立分档完成 · 绝不调 Codex"]),
    ("n3p", 578, 578, 156, 76, "user",  "③B 拍板定方案",
     ["看简明计划 + 验收标准", "拍板开工 · 存 ACTIVE.md"]),
    ("c1",  786, 382, 234, 60, "codex", "主力编码 / 重构 / 单测",
     ["Codex · gpt-6.2-sol (high)"]),
    ("c2",  786, 454, 234, 60, "codex", "超高难度 / 前端突破 / 升档",
     ["Codex · gpt-6.2-astra (high)"]),
    ("c3",  786, 526, 234, 60, "codex", "参考图 / 视觉配图",
     ["Codex · imagegen 落盘"]),
    ("n5", 1062, 486, 164, 86, "codex", "⑤ /team-review 二审",
     ["Codex 只读安全/逻辑审", "≤5 条硬问题 · 也可审 AGY"]),
    ("n6", 1300, 164, 188, 102, "agy",  "⑥ 验收 & 异源交叉审",
     ["本地测试 + browser / remote-ops", "AGY 读 diff 交叉审（0 Codex 耗）", "大白话汇报 + 模型明细"]),
    ("n7", 1668, 173, 148, 86, "user",  "⑦ 授权提交 & 收尾",
     ["你确认后 commit / push", "结束协作敲 /solo"]),
]

GROUPS = [
    ("grp_codex", 766, 344, 274, 258, "group",
     "④ Codex 后台执行（总指挥写详尽任务单）"),
]

GATES = [
    ("g1",     236, 269, 116, 100, "需求清楚？", "明确 / 模糊"),
    ("g2",     408, 269, 120, 100, "要拉 Codex？", "单兵 / /team"),
    ("g3",     598, 424, 116, 100, "大档 / 核心？", "需拍板吗"),
    ("g_risk", 1086, 344, 116, 96, "高危 / 安全？", "按风险分级审"),
    ("g5",     1520, 166, 116, 100, "你验收通过？", "满意 / 返工"),
]

HANDOFF_PANEL = {
    "id": "n_handoff",
    "x": 1312, "y": 422, "w": 504, "h": 180,
    "title": "跨会话 / 断额度接力区（/dev-handoff · 双端同名）",
    "bullets": [
        ("什么时候用：", "要换新会话 · Antigravity 突发断额度 · 切到 Codex 独立续做"),
        ("统一断点单：", "~/.agents/handoffs/<项目名>/ACTIVE.md（不污染项目 Git）"),
        ("自动 + 手动：", "中/大任务里程碑自动刷新；平时随时敲 /dev-handoff 保存现场"),
        ("无缝切棒：", "Antigravity 断电 → 开 Codex 读 ACTIVE.md 续做；恢复后切回验收"),
    ],
}

EDGES = [
    ("e1",  [(196, 319), (236, 319)], "#475569", False, "", None, "middle"),
    ("e2",  [(352, 319), (408, 319)], "#16A34A", False, "清楚", (380, 307), "middle"),
    ("e3",  [(294, 369), (294, 452)], "#D97706", False, "模糊 / 多条大需求", (302, 412), "start"),
    ("e4",  [(376, 495), (468, 495), (468, 369)], "#16A34A", False, "出任务单", (424, 483), "middle"),
    ("e5",  [(468, 269), (468, 217), (602, 217)], "#3B82F6", False, "默认单兵（不敲 /team）", (526, 205), "middle"),
    ("e6",  [(528, 319), (558, 319), (558, 474), (598, 474)], "#7C3AED", False, "敲 /team（重代码/攻坚/出图）", (566, 386), "start"),
    ("e7",  [(656, 524), (656, 578)], "#D97706", False, "是（大档）", (664, 553), "start"),
    ("e8",  [(734, 616), (750, 616), (750, 514), (766, 514)], "#16A34A", False, "拍板", (742, 566), "end"),
    ("e9",  [(714, 474), (766, 474)], "#16A34A", False, "否（中档）", (740, 462), "middle"),
    # Quota failover: Codex -> Antigravity
    ("e10", [(808, 344), (808, 260)], "#DC2626", False, "Codex 耗尽 → Antigravity 自动接管", (798, 304), "end"),
    # Solo track -> verify
    ("e11", [(846, 215), (1300, 215)], "#475569", False, "单兵完成 → 进入验收（核心改动可手动 /team-review）", (1073, 203), "middle"),
    # Codex -> Risk Gate
    ("e12", [(1040, 392), (1086, 392)], "#7C3AED", False, "", None, "middle"),
    # Risk Gate NO -> straight to AGY cross-review & verify (0 Codex tokens!)
    ("e13", [(1144, 344), (1144, 238), (1300, 238)], "#16A34A", False, "否（常规：免 Codex 审，省 Token）", (1134, 294), "end"),
    # Risk Gate YES -> Codex /team-review deep second review
    ("e14", [(1144, 440), (1144, 486)], "#7C3AED", False, "是（高危/核心/安全）", (1152, 466), "start"),
    # Review fail -> rework loop below grp_codex (<=2 rounds)
    ("e15", [(1144, 572), (1144, 636), (903, 636), (903, 602)], "#DC2626", False, "有 [确定] 问题：打回修复（≤2 轮）", (1026, 626), "middle"),
    # Review pass -> AGY verify
    ("e16", [(1226, 529), (1266, 529), (1266, 256), (1300, 256)], "#16A34A", False, "通过", (1258, 392), "end"),
    # Verify -> User Acceptance
    ("e17", [(1488, 216), (1520, 216)], "#475569", False, "", None, "middle"),
    # Accepted -> Git & Finish
    ("e18", [(1636, 216), (1668, 216)], "#16A34A", False, "通过", (1652, 204), "middle"),
    # Top loopback: acceptance failed / req changed
    ("e19", [(1578, 166), (1578, 114), (116, 114), (116, 276)], "#2563EB", True,
     "⑥ 验收不通过 / 需求变更 → 回 ① 重新收敛或改派", (847, 102), "middle"),
    # Handoff relay connectors
    ("e20", [(1398, 266), (1398, 422)], "#2563EB", True, "存断点 /dev-handoff", (1390, 356), "end"),
    ("e21", [(1458, 422), (1458, 266)], "#2563EB", True, "恢复后切回继续验收", (1466, 356), "start"),
]

BOTTOM_CARDS = [
    {
        "id": "card1", "x": 36, "y": 692, "w": 576, "h": 334,
        "title": "如果这样 → 我该做什么？（v2 操作速查）",
        "rows": [
            ("平时普通问答 / 小改动", "直接聊，无需命令（默认纯 Antigravity，绝不偷调 Codex）"),
            ("想法模糊 / 一次多条大需求", "敲 /dev-ask → 一次问清出任务单，再选 /dev-task 或 /team"),
            ("明确任务 · 只用 Antigravity", "敲 /dev-task → 单兵分档完成并验收；涉高危可手动 /team-review"),
            ("重编码 / 攻坚 / 前端突破 / 出图", "敲 /team → 本会话持续协作；做完想退回单兵敲 /solo"),
            ("想对高危或 AGY 代码做二审", "随时敲 /team-review → 仅本次只读调 Codex 交叉审查"),
            ("新项目缺测试与核心模块登记", "敲 /dev-init → 只补项目 AGENTS.md 与基础 .gitignore"),
            ("换会话 / 断额度要切到另一端", "敲 /dev-handoff（两端同名）→ 读 ACTIVE.md 无损接棒"),
        ],
    },
    {
        "id": "card2", "x": 636, "y": 692, "w": 636, "h": 334,
        "title": "测试与审查分工 · 兜底判据（v2 核心规则）",
        "rows": [
            ("测试归 Antigravity", "本地单测、构建、browser / remote-ops 统一由 AGY 验收，不烧 Codex 额度"),
            ("异源交叉审查", "常规中/大档（Codex 写）由 AGY 读 diff 直接交叉审（Gemini 审 GPT，0 Codex 耗）"),
            ("按风险分级二审", "仅命中高危/核心/鉴权安全，或手动审 AGY 代码时才触发 /team-review（≤2 轮）"),
            ("详细派单与省额度", "大范围调研派 AGY research；编码由 AGY 写详尽任务单派 sol / astra (high)"),
            ("Codex 断额度", "≤15% 自动提醒并收紧派活；耗尽由 Antigravity 自动接管，不中断业务"),
            ("AGY 断额度", "中/大任务里程碑自动预存 ACTIVE.md；突发断电直接开 Codex 无损续做"),
            ("安全与大白话汇报", "同仓库串行写 · Git 由你授权提交 · 交付大白话在前，技术与模型明细在末节"),
        ],
    },
    {
        "id": "card3", "x": 1296, "y": 692, "w": 520, "h": 334,
        "title": "图例与 v2 对 v1 的改动",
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
    colors = {"#475569", "#16A34A", "#D97706", "#3B82F6", "#7C3AED", "#DC2626", "#2563EB"}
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
        '<text x="36" y="46" font-size="24" font-weight="700" fill="#0F172A">'
        'Antigravity + Codex 双 Agent 开发工作流（v2 · 异源交叉审查版）</text>'
    )
    parts.append(
        '<text x="36" y="72" font-size="13" fill="#64748B">'
        '实线 = 主流程   绿线 = 通过/免审直达   红线 = 打回返工/额度接管   蓝虚线 = 回流/跨端接力   '
        '测试与常规交叉审归 Antigravity（0 Codex 耗），高危/安全才用 /team-review</text>'
    )
    parts.append(f'<line x1="36" y1="84" x2="{W-36}" y2="84" stroke="#E2E8F0" stroke-width="1"/>')

    # Groups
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
        elif len(lines) == 2:
            parts.append(
                f'<text x="{cx}" y="{y + 28}" text-anchor="middle" font-size="14" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            for idx, ln in enumerate(lines):
                parts.append(
                    f'<text x="{cx}" y="{y + 50 + idx * 18}" text-anchor="middle" font-size="11.5" '
                    f'fill="{st["sub"]}">{html.escape(ln)}</text>'
                )
        else:
            parts.append(
                f'<text x="{cx}" y="{y + 26}" text-anchor="middle" font-size="14" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            for idx, ln in enumerate(lines):
                parts.append(
                    f'<text x="{cx}" y="{y + 48 + idx * 18}" text-anchor="middle" font-size="11.2" '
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
            f'<text x="{cx}" y="{cy - 2}" text-anchor="middle" font-size="13" '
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
            lx1 = x + 20
            lx2 = x + 258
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
                ("agy",    "Antigravity 主导（单兵/总指挥/交叉审）"),
                ("codex",  "Codex 执行 / 高危二审 / 出图"),
                ("user",   "用户动作 / 拍板 / 授权"),
                ("danger", "断额度 / 换会话接力区"),
            ]
            for idx, (k, txt) in enumerate(box_items):
                yy = y + 54 + idx * 28
                bs = STYLES[k]
                parts.append(
                    f'<rect x="{lx2}" y="{yy}" width="28" height="18" rx="4" '
                    f'fill="{bs["fill"]}" stroke="{bs["stroke"]}" stroke-width="1.5"/>'
                )
                parts.append(
                    f'<text x="{lx2 + 36}" y="{yy + 13}" font-size="11.5" fill="#334155">{txt}</text>'
                )
            dy = y + 168
            bs = STYLES["gate"]
            parts.append(
                f'<polygon points="{lx2+14},{dy} {lx2+28},{dy+10} {lx2+14},{dy+20} {lx2},{dy+10}" '
                f'fill="{bs["fill"]}" stroke="{bs["stroke"]}" stroke-width="1.5"/>'
            )
            parts.append(
                f'<text x="{lx2 + 36}" y="{dy + 14}" font-size="11.5" fill="#334155">决策闸门（分叉判断）</text>'
            )
            # v2 vs v1 changelog right inside Card 3!
            parts.append(
                f'<line x1="{x + 16}" y1="{y + 202}" x2="{x + w - 16}" y2="{y + 202}" '
                f'stroke="#E2E8F0" stroke-width="1"/>'
            )
            parts.append(
                f'<text x="{x + 20}" y="{y + 224}" font-size="12.5" font-weight="700" fill="#0F172A">'
                f'v2 对 v1 的改动（2026-12-08）</text>'
            )
            diffs = [
                "① 新增「高危/安全？」闸门：常规中/大档直通验收，不再盲目消耗 Codex 审查额度",
                "② 确立异源交叉审：Codex 写常规代码由 AGY 读 diff 交叉审 + 跑测试（0 Codex 耗）",
                "③ 仅高危/核心/安全改动，或手动审 AGY 单兵代码时才按需触发 /team-review",
                "④ 源文件：同目录 Antigravity-Codex-工作流-v2.drawio（支持继续迭代 v3）",
            ]
            for idx, nt in enumerate(diffs):
                parts.append(
                    f'<text x="{x + 20}" y="{y + 248 + idx * 21}" font-size="11.2" fill="#475569">'
                    f'{html.escape(nt)}</text>'
                )

    parts.append("</svg>")
    return "\n".join(parts)


def build_drawio() -> str:
    mxfile = ET.Element("mxfile", host="app.diagrams.net", modified="2026-12-08T21:58:00.000Z",
                        agent="Antigravity", version="24.7.17", type="device")
    diagram = ET.SubElement(mxfile, "diagram", id="workflow-v2", name="Antigravity-Codex-v2")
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

    add_vertex(
        "hdr_title",
        "<b>Antigravity + Codex 双 Agent 开发工作流（v2 · 异源交叉审查版）</b>",
        "text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;fontSize=22;fontColor=#0F172A;fontFamily=Microsoft YaHei;",
        36, 18, 1050, 34,
    )
    add_vertex(
        "hdr_sub",
        "实线 = 主流程 ｜ 绿线 = 通过/免审直达 ｜ 红线 = 打回返工/额度接管 ｜ 蓝虚线 = 回流/跨端接力 ｜ 测试与常规交叉审归 Antigravity（0 Codex 耗），高危/安全才用 /team-review",
        "text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;fontSize=12;fontColor=#64748B;fontFamily=Microsoft YaHei;",
        36, 52, 1750, 24,
    )

    for gid, x, y, w, h, kind, title in GROUPS:
        st = STYLES[kind]
        style = (
            f"rounded=1;whiteSpace=wrap;html=1;dashed=1;dashPattern=6 4;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;"
            f"verticalAlign=top;spacingTop=6;fontSize=11;fontStyle=1;fontColor={st['title']};fontFamily=Microsoft YaHei;"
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
        f"<b style='font-size:13px;color:{st['title']}'>{hp['title']}</b><hr style='border:0;border-top:1px solid #FECACA;margin:6px 0;'/>"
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
                "• <b>实线灰</b>：主流程 ｜ <b>实线绿</b>：通过/免审直达<br/>"
                "• <b>实线红</b>：打回返工 / Codex 耗尽自动接管 ｜ <b>蓝虚线</b>：回流 / 跨端接力<br/>"
                "• <b>蓝框</b>：Antigravity 主导 ｜ <b>紫框</b>：Codex 执行/二审/出图 ｜ <b>灰框</b>：用户动作 ｜ <b>黄菱形</b>：闸门<br/>"
                "<hr style='border:0;border-top:1px solid #E2E8F0;margin:6px 0;'/>"
                "<b>v2 对 v1 的改动（2026-12-08）</b><br/>"
                "<span style='color:#475569'>"
                "① 新增「高危/安全？」闸门：常规中/大档直通验收，省去无效 Codex 审查 Token<br/>"
                "② 确立异源交叉审：Codex 写的常规代码由 AGY 读 diff 交叉审 + 跑测试（0 Codex 耗）<br/>"
                "③ 仅高危/核心/安全改动，或手动审 AGY 单兵代码时才触发 /team-review</span>"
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
html_path = PREVIEW_DIR / "workflow.html"
drawio_path.write_text(drawio_text, encoding="utf-8")
html_path.write_text(
    f'<!doctype html><html><head><meta charset="utf-8">'
    f'<style>html,body{{margin:0;padding:0;background:#fff;overflow:hidden;}}</style>'
    f'</head><body>{svg_text}</body></html>',
    encoding="utf-8",
)
print("Generated:", drawio_path, drawio_path.stat().st_size, "bytes")
