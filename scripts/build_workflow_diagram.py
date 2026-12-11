"""Generate v5 requirement-driven control flow diagram (.drawio + high-DPI PNG) for agy-codex-workflow."""

from __future__ import annotations

import html
import os
import pathlib
import subprocess
import tempfile
import xml.etree.ElementTree as ET

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "docs" / "workflow"
OUT_DIR.mkdir(parents=True, exist_ok=True)

W, H = 2080, 1260

STYLES = {
    "user":    {"fill": "#F5F6F8", "stroke": "#64748B", "title": "#0F172A", "sub": "#475569"},
    "agy":     {"fill": "#EEF5FF", "stroke": "#3B82F6", "title": "#1E3A8A", "sub": "#334155"},
    "codex":   {"fill": "#F4F0FF", "stroke": "#7C3AED", "title": "#4C1D95", "sub": "#475569"},
    "ctrl":    {"fill": "#ECFDF5", "stroke": "#059669", "title": "#065F46", "sub": "#334155"},
    "gate":    {"fill": "#FFFBEB", "stroke": "#D97706", "title": "#92400E", "sub": "#78350F"},
    "auth":    {"fill": "#FEF2F2", "stroke": "#DC2626", "title": "#991B1B", "sub": "#7F1D1D"},
    "danger":  {"fill": "#FEF2F2", "stroke": "#DC2626", "title": "#991B1B", "sub": "#475569"},
    "ctrlgrp": {"fill": "#F0FDFA", "stroke": "#0D9488", "title": "#115E59", "sub": "#475569"},
    "card":    {"fill": "#F8FAFC", "stroke": "#CBD5E1", "title": "#0F172A", "sub": "#334155"},
}

GROUPS = [
    (
        "grp_ctrl", 36, 94, 2008, 102, "ctrlgrp",
        "All-in-One 插件总控层（agy-codex-workflow v5 · 零自启动 · 精简 15 项核心设置 · 原生 Markdown 需求直览）",
    ),
]

BOXES = [
    # Control plane header bar
    ("cp1", 54, 124, 640, 60, "ctrl", "AGY × Codex Manager（左侧全局总控台）",
     ["4 大精简分类（模型与调度 / 安全与 Git / 面板与显示 / 会话与模型源）· 总览 Astra & 推理强度一键切换"]),
    ("cp2", 720, 124, 640, 60, "ctrl", "Codex Live（右侧实时监控台）",
     ["纯净 Markdown 需求预览（与系统尾注分离）· 授权来源徽章 · 可点击快照胶囊 · 手动刷新与步骤流"]),
    ("cp3", 1386, 124, 640, 60, "ctrl", "内联任务条 + 轻量安全引擎（dispatch_guard · ~160 行）",
     ["强制显式 user_authorization · 极薄防空话校验 · 后台静默 Git 快照 · 首轮/返工幂等尾注"]),

    # Main workflow
    ("n1", 36, 384, 152, 92, "user", "① 提出需求",
     ["新项目可先 /dev-init", "大白话描述目标与场景"]),
    ("n2", 196, 548, 208, 106, "agy", "② /dev-ask 需求澄清",
     ["轻量了解现状 · ask_question 点选", "只聊业务、交互、规则与验收标准", "输出纯粹需求规格单（不写施工图）"]),

    ("n3a", 636, 240, 290, 102, "agy", "③A /dev-task 纯 AGY 单兵",
     ["AGY 自主读代码、设计与实现", "严禁自启动配置或偷调 codex_*", "默认路径 · 0 Codex 额度消耗"]),

    ("n3b", 636, 382, 290, 122, "agy", "③B /team 整理纯净需求 Prompt",
     ["读模型/额度策略 · 打开 Codex Live", "聊清确认无误即直发自由 Markdown", "三不写：不写改法 / 不锁文件 / 不画样式"]),

    ("n_guard", 636, 546, 290, 114, "ctrl", "dispatch_guard 轻量安全门",
     ["① Auth Gate：校验显式授权原话摘录", "② 极薄防空话校验 + 静默 Git 快照", "③ display/wire 分离：仅对 Codex 拼尾注"]),

    ("n_codex", 996, 404, 332, 168, "codex", "④ Codex 全权自主实现",
     ["默认主力 Sol（开启 Astra 可用于重任务）", "自己探索仓库 · 自主决定修改/新建文件", "自主设计代码架构与未指定页面样式", "保护未提交改动 · 禁擅自 commit/push"]),

    ("n_review", 1388, 548, 224, 96, "codex", "/team-review 独立终审",
     ["按需显式触发（只读自由 Prompt）", "≤5 条 [确定]/[建议] 硬问题", "可审 Codex 也可审 AGY 单兵"]),

    ("n_verify", 1388, 242, 248, 124, "agy", "⑤ 客观验收与大白话汇报",
     ["核对改动文件与未提交保护", "只抓硬伤与漏需求（不审代码风格）", "补跑必要验证/实测 · 大白话交付"]),

    ("n_done", 1882, 254, 162, 100, "user", "⑥ 确认提交",
     ["用户授权 git commit", "按需 /solo 退回单兵", "或 /dev-handoff 留断点"]),
]

GATES = [
    ("g1", 232, 378, 136, 104, "gate", "需求是否清晰？", "明确 / 模糊"),
    ("g_auth", 412, 370, 170, 120, "auth", "选谁来做？", "显式授权才调 Codex"),
    ("g_ok", 1688, 248, 140, 112, "gate", "验收通过？", "满意 / 自然返工"),
]

HANDOFF_PANEL = {
    "id": "n_handoff",
    "x": 1666, "y": 462, "w": 378, "h": 196,
    "title": "按需辅助工具（零强制绑定）",
    "bullets": [
        ("/dev-handoff：", "换会话或交棒时手写 ACTIVE.md"),
        ("/dev-background：", "换会话聊新话题复制纯文本背景"),
        ("/team-review：", "随时对当前改动做只读硬问题二审"),
        ("/solo：", "随时退出 /team 协作态切回单兵"),
    ],
}

EDGES = [
    ("e1", [(188, 430), (232, 430)], "#475569", False, "", None, "middle"),
    ("e2", [(368, 430), (412, 430)], "#16A34A", False, "明确", (390, 418), "middle"),
    ("e3", [(300, 482), (300, 548)], "#D97706", False, "模糊", (312, 518), "start"),
    ("e4", [(404, 601), (497, 601), (497, 490)], "#16A34A", False, "确认需求规格单", (450, 588), "middle"),

    # Solo path
    ("e5", [(497, 370), (497, 291), (636, 291)], "#3B82F6", False, "默认单兵 / /dev-task", (560, 279), "middle"),
    # Team path
    ("e6", [(582, 430), (636, 430)], "#DC2626", False, "/team 或\n点名 Codex", (608, 405), "middle"),

    # Team -> Guard -> Codex
    ("e7", [(781, 504), (781, 546)], "#059669", False, "纯 Markdown 需求", (791, 528), "start"),
    ("e8", [(926, 603), (962, 603), (962, 488), (996, 488)], "#16A34A", False, "放行 + 附尾注", (960, 622), "middle"),

    # Quota exhausted failover
    ("e_failover", [(1162, 404), (1162, 318), (926, 318)], "#DC2626", True, "额度耗尽 → AGY 接管", (1046, 306), "middle"),

    # Solo -> Verify
    ("e_solo_v", [(926, 276), (1388, 276)], "#475569", False, "单兵完成 → 验收汇报", (1156, 264), "middle"),
    # Codex -> Verify
    ("e_codex_v", [(1328, 466), (1360, 466), (1360, 324), (1388, 324)], "#16A34A", False, "交付结果", (1358, 396), "end"),

    # Verify -> Acceptance
    ("e_v_ok", [(1636, 304), (1688, 304)], "#475569", False, "", None, "middle"),
    # Accepted -> Done
    ("e_ok_done", [(1828, 304), (1882, 304)], "#16A34A", False, "通过", (1855, 292), "middle"),

    # Optional review loop
    ("e_rev_in", [(1500, 366), (1500, 548)], "#7C3AED", True, "可选 /team-review", (1510, 456), "start"),

    # Natural rework loop back to Codex
    ("e_rework", [(1758, 360), (1758, 418), (1646, 418), (1646, 686), (1162, 686), (1162, 572)], "#DC2626", False,
     "有硬伤 / 偏离需求 → 同线程自然反馈（实测现象 + 期望效果，≤2 轮）", (1404, 675), "middle"),

    # Top loopback for scope change
    ("e_top", [(1758, 248), (1758, 214), (112, 214), (112, 384)], "#2563EB", True,
     "新需求 / 重大方向变更 → 回到 ① 重新对齐需求", (940, 206), "middle"),
]

BOTTOM_CARDS = [
    {
        "id": "card1", "x": 36, "y": 738, "w": 648, "h": 486,
        "title": "日常怎么用？（v5 极简操作速查）",
        "rows": [
            ("想法还模糊，先聊清楚", "敲 /dev-ask → 轻量了解现状 + 点选定细节，输出「纯需求规格单」"),
            ("决定让 Antigravity 自己做", "直接聊或回 /dev-task：纯单兵完成，0 Codex 额度，严禁自启动"),
            ("决定派给 Codex 全权实现", "回 /team 开工（或自然语言点名 Codex）：确认无误直接发需求给 Codex"),
            ("临时切高阶模型或推理强度", "在总览页右上策略卡直接一键切换 Astra 开关与推理强度（low..xhigh）"),
            ("检查 Gemini 有没有乱写施工图", "点开 Codex Live 的 Prompt 抽屉：原生 Markdown 渲染纯需求，零尾注干扰"),
            ("做完想让另一模型把关挑刺", "随时显式敲 /team-review：只读终审，最多报 5 条确定/建议硬问题"),
        ],
    },
    {
        "id": "card2", "x": 716, "y": 738, "w": 672, "h": 486,
        "title": "v5 核心设计原则（为什么比 v4 效果更好？）",
        "rows": [
            ("彻底取消施工图与协议税", "删除 v4 的 7 字段 brief JSON、磁盘锚点核验、白名单越界审计与三档分流"),
            ("三不写红线，释放 Codex 强项", "Gemini 不写代码步骤、不锁文件清单、不画未指定样式；全交 Codex 自主决策"),
            ("display 与 wire Prompt 彻底分离", "面板只显示纯净需求 Markdown；仅发给 Codex 时幂等附 5 行安全与自主尾注"),
            ("四层零自启动显式授权锁不变", "Rule 禁令 + 工具描述警告 + 服务端 user_authorization 硬拦截 + UI 溯源徽章"),
            ("客观验收 3 步 + 2 轮止损", "只核对需求遗漏、逻辑 Bug 与未提交保护，不当风格警察，返工只说现象与期望"),
            ("控制台大瘦身（26 项 → 15 项）", "删 11 项摆设开关，合并为 4 大清晰分类；新增恢复默认、模型点选与快照复制"),
        ],
    },
    {
        "id": "card3", "x": 1420, "y": 738, "w": 624, "h": 486,
        "title": "图例与 v5 核心重构摘要（2026-12-10）",
        "legend": True,
    },
]


def _render_multiline_text(
    parts: list[str], x: float, y: float, text: str, *, anchor: str, size: float, color: str, weight: str = "600", line_h: float = 14
) -> None:
    lines = text.split("\n")
    start_y = y - (len(lines) - 1) * line_h / 2
    for idx, ln in enumerate(lines):
        parts.append(
            f'<text x="{x}" y="{start_y + idx * line_h}" text-anchor="{anchor}" '
            f'font-size="{size}" font-weight="{weight}" fill="{color}" '
            f'paint-order="stroke" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round">{html.escape(ln)}</text>'
        )


def build_svg() -> str:
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
        "<defs><style>text { font-family: \"Microsoft YaHei\", \"PingFang SC\", \"Segoe UI\", sans-serif; }</style>",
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
        '<text x="36" y="44" font-size="25" font-weight="700" fill="#0F172A">'
        "Antigravity + Codex 双 Agent 研发控制流（v5 · 极简需求驱动版）</text>"
    )
    parts.append(
        '<text x="36" y="70" font-size="13.2" fill="#64748B">'
        "绝对零自启动（仅显式 /team / /team-review 或自然语言明示放行） ｜ "
        "AGY 负责聊清需求与验收（三不写） ｜ Codex 全权自主实现代码与样式 ｜ 控制台精简高效</text>"
    )
    parts.append(f'<line x1="36" y1="82" x2="{W - 36}" y2="82" stroke="#E2E8F0" stroke-width="1"/>')

    for gid, x, y, w, h, kind, title in GROUPS:
        st = STYLES[kind]
        parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" '
            f'fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.6" stroke-dasharray="6 4"/>'
        )
        parts.append(
            f'<text x="{x + w / 2}" y="{y + 21}" text-anchor="middle" font-size="12.2" '
            f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
        )

    for bid, x, y, w, h, kind, title, lines in BOXES:
        st = STYLES[kind]
        stroke_w = "2.1" if bid in {"n_guard", "n_codex"} else "1.6"
        parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" '
            f'fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="{stroke_w}"/>'
        )
        cx = x + w / 2
        if len(lines) == 1:
            parts.append(
                f'<text x="{cx}" y="{y + 24}" text-anchor="middle" font-size="13" font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            parts.append(
                f'<text x="{cx}" y="{y + 44}" text-anchor="middle" font-size="11.2" fill="{st["sub"]}">{html.escape(lines[0])}</text>'
            )
        else:
            step = 20 if len(lines) <= 3 else 26
            top = 26 if len(lines) <= 3 else 30
            parts.append(
                f'<text x="{cx}" y="{y + top}" text-anchor="middle" font-size="13.4" font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            for idx, ln in enumerate(lines):
                parts.append(
                    f'<text x="{cx}" y="{y + top + 24 + idx * step}" text-anchor="middle" font-size="11.4" fill="{st["sub"]}">{html.escape(ln)}</text>'
                )

    for gid, x, y, w, h, kind, title, sub in GATES:
        st = STYLES[kind]
        cx, cy = x + w / 2, y + h / 2
        pts = f"{cx},{y} {x + w},{cy} {cx},{y + h} {x},{cy}"
        sw = "2.2" if kind == "auth" else "1.6"
        parts.append(f'<polygon points="{pts}" fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="{sw}"/>')
        parts.append(
            f'<text x="{cx}" y="{cy - 3}" text-anchor="middle" font-size="12.8" font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
        )
        parts.append(
            f'<text x="{cx}" y="{cy + 16}" text-anchor="middle" font-size="10.8" fill="{st["sub"]}">{html.escape(sub)}</text>'
        )

    hp = HANDOFF_PANEL
    st = STYLES["card"]
    parts.append(
        f'<rect x="{hp["x"]}" y="{hp["y"]}" width="{hp["w"]}" height="{hp["h"]}" rx="10" '
        f'fill="{st["fill"]}" stroke="#94A3B8" stroke-width="1.5" stroke-dasharray="5 3"/>'
    )
    parts.append(
        f'<text x="{hp["x"] + 16}" y="{hp["y"] + 28}" font-size="13.2" font-weight="700" fill="#0F172A">{html.escape(hp["title"])}</text>'
    )
    parts.append(
        f'<line x1="{hp["x"] + 14}" y1="{hp["y"] + 40}" x2="{hp["x"] + hp["w"] - 14}" y2="{hp["y"] + 40}" stroke="#E2E8F0" stroke-width="1"/>'
    )
    for idx, (k, v) in enumerate(hp["bullets"]):
        yy = hp["y"] + 68 + idx * 32
        parts.append(
            f'<text x="{hp["x"] + 16}" y="{yy}" font-size="11.6" fill="#334155">'
            f'<tspan font-weight="700" fill="#1E3A8A">{html.escape(k)}</tspan>{html.escape(v)}</text>'
        )

    for eid, pts, color, dashed, label, lpos, lalign in EDGES:
        d = "M " + " L ".join(f"{px} {py}" for px, py in pts)
        dash_attr = ' stroke-dasharray="6 4"' if dashed else ""
        mid = "arr_" + color.lstrip("#")
        parts.append(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.9"{dash_attr} marker-end="url(#{mid})"/>')
        if label and lpos:
            _render_multiline_text(parts, lpos[0], lpos[1], label, anchor=lalign, size=11.3, color=color)

    parts.append(f'<line x1="36" y1="714" x2="{W - 36}" y2="714" stroke="#E2E8F0" stroke-width="1"/>')

    for card in BOTTOM_CARDS:
        x, y, w, h = card["x"], card["y"], card["w"], card["h"]
        st = STYLES["card"]
        parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.4"/>')
        parts.append(f'<text x="{x + 18}" y="{y + 30}" font-size="14.2" font-weight="700" fill="{st["title"]}">{html.escape(card["title"])}</text>')
        parts.append(f'<line x1="{x + 16}" y1="{y + 42}" x2="{x + w - 16}" y2="{y + 42}" stroke="#E2E8F0" stroke-width="1"/>')
        if not card.get("legend"):
            for idx, (k, v) in enumerate(card["rows"]):
                yy = y + 76 + idx * 68
                parts.append(f'<text x="{x + 18}" y="{yy}" font-size="12.5" font-weight="700" fill="#1E3A8A">• {html.escape(k)}</text>')
                parts.append(f'<text x="{x + 30}" y="{yy + 21}" font-size="11.6" fill="#475569">{html.escape(v)}</text>')
        else:
            lx1, lx2 = x + 20, x + 270
            arrow_items = [
                ("#475569", False, "主流程"),
                ("#16A34A", False, "确认放行 / 验收通过"),
                ("#DC2626", False, "显式授权 / 自然返工"),
                ("#2563EB", True, "需求变更回流 / 可选二审"),
            ]
            for idx, (c, dsh, txt) in enumerate(arrow_items):
                yy = y + 70 + idx * 30
                da = ' stroke-dasharray="5 3"' if dsh else ""
                mid = "arr_" + c.lstrip("#")
                parts.append(f'<line x1="{lx1}" y1="{yy}" x2="{lx1 + 44}" y2="{yy}" stroke="{c}" stroke-width="2"{da} marker-end="url(#{mid})"/>')
                parts.append(f'<text x="{lx1 + 54}" y="{yy + 4}" font-size="11.6" fill="#334155">{txt}</text>')

            box_items = [
                ("ctrl",   "总控台 / dispatch_guard 安全门"),
                ("agy",    "Antigravity（需求澄清 / 单兵 / 验收）"),
                ("codex",  "Codex（全权自主实现 / 只读终审）"),
                ("user",   "用户动作（提需求 / 拍板 / 授权提交）"),
                ("auth",   "显式授权闸门（严禁自启动 Codex）"),
            ]
            for idx, (k, txt) in enumerate(box_items):
                yy = y + 56 + idx * 27
                bs = STYLES[k]
                parts.append(f'<rect x="{lx2}" y="{yy}" width="26" height="16" rx="4" fill="{bs["fill"]}" stroke="{bs["stroke"]}" stroke-width="1.5"/>')
                parts.append(f'<text x="{lx2 + 34}" y="{yy + 12}" font-size="11.4" fill="#334155">{txt}</text>')

            parts.append(f'<line x1="{x + 16}" y1="{y + 204}" x2="{x + w - 16}" y2="{y + 204}" stroke="#E2E8F0" stroke-width="1"/>')
            parts.append(f'<text x="{x + 20}" y="{y + 232}" font-size="13.2" font-weight="700" fill="#0F172A">v5 对 v4 的关键瘦身与重构</text>')
            upgrades = [
                "① 砍掉施工图协议税：删除 brief/rework_brief/review_brief JSON 与越界审计",
                "② 角色回归本位：/dev-ask 出纯需求单，/team 严守三不写把实现交还 Codex",
                "③ 服务端瘦身 86%：1232 行 brief_guard 重构为 ~160 行 dispatch_guard",
                "④ display/wire 分离：Codex Live 渲染纯净需求，Codex 收到安全与自主尾注",
                "⑤ 控制台大瘦身：删 11 项复杂开关，新增总览快捷切换、模型点选与恢复默认",
                "⑥ Codex 侧闭环：更新 AGENTS 第 8 节响应 [AGY-Codex Runtime Context]",
            ]
            for idx, line in enumerate(upgrades):
                parts.append(
                    f'<text x="{x + 20}" y="{y + 264 + idx * 34}" font-size="11.6" fill="#475569">{html.escape(line)}</text>'
                )

    parts.append("</svg>")
    return "\n".join(parts)


def build_drawio() -> str:
    mxfile = ET.Element("mxfile", host="app.diagrams.net", type="device")
    diagram = ET.SubElement(mxfile, "diagram", id="v5-workflow", name="Antigravity-Codex-工作流-v5")
    model = ET.SubElement(
        diagram, "mxGraphModel", dx="1422", dy="794", grid="1", gridSize="10", guides="1",
        tooltips="1", connect="1", arrows="1", fold="1", page="1", pageScale="1",
        pageWidth=str(W), pageHeight=str(H), math="0", shadow="0",
    )
    root = ET.SubElement(model, "root")
    ET.SubElement(root, "mxCell", id="0")
    ET.SubElement(root, "mxCell", id="1", parent="0")

    def add_vertex(cid: str, value: str, style: str, x: int, y: int, w: int, h: int) -> None:
        cell = ET.SubElement(root, "mxCell", id=cid, value=value, style=style, vertex="1", parent="1")
        ET.SubElement(cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h), **{"as": "geometry"})

    add_vertex(
        "hdr",
        "<b style='font-size:20px'>Antigravity + Codex 双 Agent 研发控制流（v5 · 极简需求驱动版）</b><br/>"
        "<span style='font-size:12px;color:#64748B'>绝对零自启动 ｜ AGY 聊清需求与验收（三不写） ｜ Codex 全权自主实现代码与样式 ｜ 控制台精简高效</span>",
        "text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;rounded=0;strokeColor=none;fillColor=none;fontFamily=Microsoft YaHei;",
        36, 18, 1980, 62,
    )

    for gid, x, y, w, h, kind, title in GROUPS:
        st = STYLES[kind]
        add_vertex(
            gid, f"<b>{title}</b>",
            f"rounded=1;whiteSpace=wrap;html=1;verticalAlign=top;spacingTop=6;dashed=1;dashPattern=6 4;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.5;fontColor={st['title']};fontSize=12;fontFamily=Microsoft YaHei;",
            x, y, w, h,
        )

    for bid, x, y, w, h, kind, title, lines in BOXES:
        st = STYLES[kind]
        val = f"<b style='font-size:13px;color:{st['title']}'>{title}</b><br/>" + "<br/>".join(
            f"<span style='font-size:11px;color:{st['sub']}'>{ln}</span>" for ln in lines
        )
        sw = "2" if bid in {"n_guard", "n_codex"} else "1.5"
        add_vertex(
            bid, val,
            f"rounded=1;whiteSpace=wrap;html=1;align=center;verticalAlign=middle;arcSize=10;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth={sw};fontFamily=Microsoft YaHei;",
            x, y, w, h,
        )

    for gid, x, y, w, h, kind, title, sub in GATES:
        st = STYLES[kind]
        val = f"<b style='font-size:12px;color:{st['title']}'>{title}</b><br/><span style='font-size:10px;color:{st['sub']}'>{sub}</span>"
        sw = "2.2" if kind == "auth" else "1.5"
        add_vertex(
            gid, val,
            f"rhombus;whiteSpace=wrap;html=1;align=center;verticalAlign=middle;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth={sw};fontFamily=Microsoft YaHei;",
            x, y, w, h,
        )

    hp = HANDOFF_PANEL
    hp_html = (
        f"<b style='font-size:13px;color:#0F172A'>{hp['title']}</b>"
        "<hr style='border:0;border-top:1px solid #E2E8F0;margin:6px 0;'/>"
        + "<br/>".join(f"<b style='color:#1E3A8A'>{k}</b><span style='color:#334155'>{v}</span>" for k, v in hp["bullets"])
    )
    add_vertex(
        hp["id"], hp_html,
        "rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=12;arcSize=8;dashed=1;"
        "fillColor=#F8FAFC;strokeColor=#94A3B8;strokeWidth=1.5;fontSize=11.5;fontColor=#334155;fontFamily=Microsoft YaHei;",
        hp["x"], hp["y"], hp["w"], hp["h"],
    )

    for eid, pts, color, dashed, label, lpos, lalign in EDGES:
        dash_str = "dashed=1;dashPattern=6 4;" if dashed else ""
        style = (
            f"edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;"
            f"strokeColor={color};strokeWidth=1.8;{dash_str}endArrow=classic;endFill=1;"
            f"fontSize=11;fontStyle=1;fontColor={color};fontFamily=Microsoft YaHei;labelBackgroundColor=#FFFFFF;"
        )
        cell = ET.SubElement(root, "mxCell", id=eid, value=label.replace("\n", "<br/>"), style=style, edge="1", parent="1")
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
                "<hr style='border:0;border-top:1px solid #E2E8F0;margin:6px 0;'/>"
                + "<br/>".join(
                    f"<b style='color:#1E3A8A'>• {k}：</b><span style='color:#475569'>{v}</span>"
                    for k, v in card["rows"]
                )
            )
        else:
            body = (
                f"<b style='font-size:13px;color:{st['title']}'>{card['title']}</b>"
                "<hr style='border:0;border-top:1px solid #E2E8F0;margin:6px 0;'/>"
                "• <b>绿青框</b>：总控台 / dispatch_guard ｜ <b>蓝框</b>：AGY 需求与验收<br/>"
                "• <b>紫框</b>：Codex 自主实现 / 二审 ｜ <b>灰框</b>：用户动作 ｜ <b>红菱形</b>：显式授权闸门<br/>"
                "<hr style='border:0;border-top:1px solid #E2E8F0;margin:6px 0;'/>"
                "<b>v5 对 v4 的关键瘦身与重构</b><br/>"
                "<span style='color:#475569'>"
                "① 砍掉施工图协议税：删除 brief/rework_brief/review_brief JSON 与越界审计<br/>"
                "② 角色回归本位：/dev-ask 出纯需求单，/team 严守三不写把实现交还 Codex<br/>"
                "③ 服务端瘦身 86%：1232 行 brief_guard 重构为 ~160 行 dispatch_guard<br/>"
                "④ display/wire 分离：Codex Live 渲染纯净需求，Codex 收到安全与自主尾注<br/>"
                "⑤ 控制台大瘦身：删 11 项复杂开关，新增总览快捷切换、模型点选与恢复默认<br/>"
                "⑥ Codex 侧闭环：更新 AGENTS 第 8 节响应 [AGY-Codex Runtime Context]</span>"
            )
        add_vertex(
            card["id"], body,
            f"rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=12;arcSize=6;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth=1.4;fontSize=11.5;fontColor=#334155;fontFamily=Microsoft YaHei;",
            x, y, w, h,
        )

    ET.indent(mxfile, space="  ")
    return ET.tostring(mxfile, encoding="unicode", xml_declaration=True)


def _find_headless_browser() -> str | None:
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for path in candidates:
        if os.path.isfile(path):
            return path
    return None


def render_png_from_svg(svg_text: str, png_path: pathlib.Path) -> bool:
    browser = _find_headless_browser()
    if not browser:
        return False
    with tempfile.TemporaryDirectory(prefix="agy-wf-v5-") as tmp:
        html_path = pathlib.Path(tmp) / "workflow-v5.html"
        html_path.write_text(
            '<!doctype html><html><head><meta charset="utf-8">'
            f"<style>html,body{{margin:0;padding:0;width:{W}px;height:{H}px;background:#fff;overflow:hidden;}}</style>"
            f"</head><body>{svg_text}</body></html>",
            encoding="utf-8",
        )
        url = html_path.resolve().as_uri()
        cmd = [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--force-device-scale-factor=2",
            f"--window-size={W},{H}",
            f"--screenshot={png_path}",
            url,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
        return proc.returncode == 0 and png_path.is_file() and png_path.stat().st_size > 10_000


def main() -> None:
    svg_text = build_svg()
    drawio_text = build_drawio()

    drawio_path = OUT_DIR / "workflow.drawio"
    png_path = OUT_DIR / "workflow.png"
    drawio_path.write_text(drawio_text, encoding="utf-8")
    print("Generated:", drawio_path, drawio_path.stat().st_size, "bytes")

    if render_png_from_svg(svg_text, png_path):
        print("Rendered PNG:", png_path, png_path.stat().st_size, "bytes")
    else:
        raise RuntimeError("Failed to render PNG via headless browser.")


if __name__ == "__main__":
    main()
