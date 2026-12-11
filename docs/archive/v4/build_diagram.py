"""Generate v4 control flow diagram (.drawio + high-DPI PNG) for agy-codex-workflow."""

from __future__ import annotations

import html
import os
import pathlib
import subprocess
import tempfile
import xml.etree.ElementTree as ET

OUT_DIR = pathlib.Path(__file__).resolve().parent

W, H = 2160, 1340

STYLES = {
    "user":    {"fill": "#F5F6F8", "stroke": "#64748B", "title": "#0F172A", "sub": "#475569"},
    "agy":     {"fill": "#EEF5FF", "stroke": "#3B82F6", "title": "#1E3A8A", "sub": "#334155"},
    "codex":   {"fill": "#F4F0FF", "stroke": "#7C3AED", "title": "#4C1D95", "sub": "#475569"},
    "ctrl":    {"fill": "#ECFDF5", "stroke": "#059669", "title": "#065F46", "sub": "#334155"},
    "gate":    {"fill": "#FFFBEB", "stroke": "#D97706", "title": "#92400E", "sub": "#78350F"},
    "auth":    {"fill": "#FEF2F2", "stroke": "#DC2626", "title": "#991B1B", "sub": "#7F1D1D"},
    "danger":  {"fill": "#FEF2F2", "stroke": "#DC2626", "title": "#991B1B", "sub": "#475569"},
    "group":   {"fill": "#FAF8FF", "stroke": "#A78BFA", "title": "#5B21B6", "sub": "#64748B"},
    "ctrlgrp": {"fill": "#F0FDFA", "stroke": "#0D9488", "title": "#115E59", "sub": "#475569"},
    "card":    {"fill": "#F8FAFC", "stroke": "#CBD5E1", "title": "#0F172A", "sub": "#334155"},
}

CONTROL_GROUP = (
    "grp_ctrl", 36, 94, 2088, 102, "ctrlgrp",
    "All-in-One 插件总控层（agy-codex-workflow v4 · 懒加载零自启动 · 策略下发 ▼ / 授权与审计事件上行 ▲）",
)

CONTROL_BOXES = [
    ("cp1", 54, 124, 668, 60, "ctrl", "AGY × Codex Manager（左侧全局总控台）",
     ["授权与派单门禁（显式授权锁 / Brief 门禁 / 派前确认 / 锚点验真 / 越界审计）· 并发/水位/模型/Git 热调"]),
    ("cp2", 746, 124, 668, 60, "ctrl", "Codex Live（右侧实时监控台）",
     ["并发切换 · 授权来源与规格/越界徽章 · 结构化可读 Markdown Brief 抽屉（可切原文复制）· 实时步骤流"]),
    ("cp3", 1438, 124, 668, 60, "ctrl", "内联派发条 + 底层硬门禁引擎（brief_guard + ${PLUGIN_DATA}）",
     ["默认懒加载不自启动 · Auth/Brief 双硬门禁 · 派发前临时索引 Git 快照 · 事后自动 Scope 越界审计"]),
]

GROUPS = [
    CONTROL_GROUP,
    ("grp_exec", 932, 384, 330, 308, "group",
     "④ 执行引擎区（按图施工 + 派前快照）"),
]

BOXES = [
    *CONTROL_BOXES,
    ("n1", 36, 384, 148, 86, "user", "① 提需求 / 建档",
     ["新项目先 /dev-init", "大白话说清目标"]),
    ("n2", 186, 546, 174, 96, "agy", "② /dev-ask 澄清",
     ["先查代码 · ask_question 点选", "锁定取舍 / 已排除方案", "只问不改 · 出锁定需求单"]),
    ("n3a", 610, 238, 270, 102, "agy", "③A /dev-task 纯单兵执行",
     ["AGY + research / browser 独立完成", "严禁自启动配置或偷调任何 codex_* 工具", "默认路径 · 0 Codex 额度消耗"]),
    ("n3b", 610, 376, 256, 140, "agy", "③B 控制者调研 & 编译 brief",
     ["热读策略（授权锁/门禁/确认时机）", "亲自查代码核实锚点、范例、契约与命令", "填 user_authorization + 结构化 brief", "命中 brief_confirm_mode → 先亮摘要拍板"]),
    ("n_gate", 610, 558, 256, 144, "ctrl", "MCP Server 硬门禁 & 编译器",
     ["① Auth Gate：校验显式用户授权摘录", "② Brief Gate：完整性 + 磁盘锚点验真", "③ 拦截无理由通配 Scope 与空泛占位符", "④ 编译整洁可读 Markdown + 注入红线"]),
    ("c0", 948, 418, 298, 56, "agy", "AGY 并行支线（文件零重叠才开）",
     ["文档 / 配置 / UI 壳子 / 辅助测试同步推进"]),
    ("c1", 948, 484, 298, 56, "codex", "主力编码 / 重构 / 单测（可多开）",
     ["Codex · sol (high) · 水位≥40% 最多 2 路"]),
    ("c2", 948, 550, 298, 56, "codex", "核心攻坚 / 前端突破 / 失败升档",
     ["Codex · astra (high)（默认禁双 astra）"]),
    ("c3", 948, 616, 298, 56, "codex", "冲突熔断上报 & 视觉出图",
     ["代码与规格冲突立即停下报「受阻熔断」"]),
    ("n_audit", 1306, 388, 212, 96, "ctrl", "⑤A 自动 Scope 越界审计",
     ["比对 changed_files vs 白/黑名单", "命中越界/禁改 → 标红告警", "同步写入返回结果与 UI 徽章"]),
    ("n5", 1318, 634, 188, 86, "codex", "⑤B /team-review 二审",
     ["review_brief 只读安全/逻辑审", "≤5 条硬问题 · 也可审 AGY"]),
    ("n6", 1590, 240, 216, 110, "agy", "⑥ 逐条 AC 验收 & 交叉审",
     ["核查 scope_audit + [AC-1..N] diff", "本地单测 + browser / remote-ops", "不达标走 rework_brief 精准纠偏"]),
    ("n7", 1986, 245, 138, 100, "user", "⑦ 授权提交 & 退单兵",
     ["确认 commit / push", "核验清场收尾", "收尾敲 /solo"]),
]

GATES = [
    ("g1", 214, 377, 116, 100, "gate", "需求清楚？", "明确 / 模糊"),
    ("g_auth", 384, 369, 156, 116, "auth", "显式授权 Codex？", "禁自启动 · 双白名单"),
    ("g_risk", 1348, 514, 128, 94, "gate", "高危 / 安全？", "按风险分级审"),
    ("g5", 1838, 245, 116, 100, "gate", "你验收通过？", "满意 / 返工"),
]

HANDOFF_PANEL = {
    "id": "n_handoff",
    "x": 1616, "y": 492, "w": 508, "h": 228,
    "title": "跨会话 / 断额度接力区（/dev-handoff · Manager 断点页签可视）",
    "bullets": [
        ("什么时候用：", "要换新会话 · AGY 突发断额度 · 切到 Codex 独立续做"),
        ("统一断点单：", "~/.agents/handoffs/<项目名>/ACTIVE.md（不污染业务 Git）"),
        ("无损承接：", "保留已拍板取舍、已排除方案与未完成 [AC-N] 断点"),
        ("无缝切棒：", "AGY 断电 → 开 Codex 读 ACTIVE.md 续做；恢复后切回验收"),
        ("纯聊背景：", "只需带背景开新会话而不动手时，直接敲 /dev-background"),
    ],
}

EDGES = [
    ("e1", [(184, 427), (214, 427)], "#475569", False, "", None, "middle"),
    ("e2", [(330, 427), (384, 427)], "#16A34A", False, "清楚", (357, 415), "middle"),
    ("e3", [(272, 477), (272, 546)], "#D97706", False, "模糊 / 多条", (280, 515), "start"),
    ("e4", [(360, 594), (462, 594), (462, 485)], "#16A34A", False, "锁定需求单", (412, 582), "middle"),
    # Default solo branch (strict no auto-start)
    ("e5", [(462, 369), (462, 289), (610, 289)], "#3B82F6", False, "默认单兵（严禁自启动）", (526, 277), "middle"),
    # Explicit auth whitelist branch
    ("e6", [(540, 427), (610, 427)], "#DC2626", False, "自然语言明示\n或 /team", (575, 405), "middle"),
    # Controller -> Server Gate
    ("e7_down", [(706, 516), (706, 558)], "#059669", False, "送检 brief\n+ 授权凭证", (696, 535), "end"),
    # Server Gate Reject -> Controller
    ("e7_rej", [(776, 558), (776, 516)], "#DC2626", False, "拦截打回\n（0 Codex 耗）", (786, 535), "start"),
    # Server Gate Pass -> Exec
    ("e8", [(866, 630), (900, 630), (900, 536), (932, 536)], "#16A34A", False, "编译可读 MD\n放行施工", (898, 654), "middle"),
    # Quota failover: Codex -> Antigravity
    ("e10", [(962, 384), (962, 314), (880, 314)], "#DC2626", False, "Codex 耗尽 → AGY 接管", (970, 354), "start"),
    # Solo track -> Verify
    ("e11", [(880, 274), (1590, 274)], "#475569", False, "单兵完成 → 进入验收（高危可手动 /team-review）", (1235, 262), "middle"),
    # Exec -> Scope Audit
    ("e12", [(1262, 436), (1306, 436)], "#059669", False, "", None, "middle"),
    # Scope Audit -> Risk Gate
    ("e12b", [(1412, 484), (1412, 514)], "#475569", False, "", None, "middle"),
    # Risk Gate NO -> AGY Verify
    ("e13", [(1476, 561), (1546, 561), (1546, 298), (1590, 298)], "#16A34A", False, "否\n（常规免二审）", (1508, 536), "middle"),
    # Risk Gate YES -> Codex /team-review
    ("e14", [(1412, 608), (1412, 634)], "#7C3AED", False, "是（高危/安全）", (1422, 624), "start"),
    # Review / Scope / AC Rework loop back to Server Gate (rework_brief)
    ("e15", [(1318, 677), (1288, 677), (1288, 744), (738, 744), (738, 702)], "#DC2626", False,
     "有 [确定] 问题 / 越界 / 熔断 → 同线程发 rework_brief 精准纠偏（≤2 轮）", (1026, 734), "middle"),
    # Review pass -> AGY Verify
    ("e16", [(1506, 677), (1564, 677), (1564, 326), (1590, 326)], "#16A34A", False, "通过", (1536, 666), "middle"),
    # Verify -> User Acceptance
    ("e17", [(1806, 295), (1838, 295)], "#475569", False, "", None, "middle"),
    # Accepted -> Git & Solo
    ("e18", [(1954, 295), (1986, 295)], "#16A34A", False, "通过", (1970, 283), "middle"),
    # Top loopback: acceptance failed / req changed (corridor y=216)
    ("e19", [(1896, 245), (1896, 216), (110, 216), (110, 384)], "#2563EB", True,
     "⑥ 验收不通过 / 需求变更 → 回 ① 重新收敛或改派", (1000, 208), "middle"),
    # Handoff relay connectors
    ("e20", [(1696, 350), (1696, 492)], "#2563EB", True, "存断点 /dev-handoff", (1688, 424), "end"),
    ("e21", [(1758, 492), (1758, 350)], "#2563EB", True, "恢复后切回验收", (1766, 424), "start"),
]

BOTTOM_CARDS = [
    {
        "id": "card1", "x": 36, "y": 792, "w": 678, "h": 512,
        "title": "如果这样 → 我该做什么？（v4 操作速查）",
        "rows": [
            ("平时问答 / 常规开发（不想动 Codex）", "直接聊或敲 /dev-task：默认纯 AGY 单兵，四层授权锁严禁自启动配置或偷调 Codex"),
            ("想法模糊 / 说不清细节 / 多条大需求", "敲 /dev-ask → 先查代码 + ask_question 交互点选，锁死取舍、已排除方案与不做项"),
            ("自然语言临时指定 Codex 干某件事", "直接说“让 Codex 来改/查 X”：仅该次任务附带自然语言授权凭证放行，做完自动回单兵"),
            ("多步协作 / 并行提速 / 前端大改", "敲 /team → 激活会话协作态，AGY 调研编译结构化 brief 并过门禁派单；收尾敲 /solo"),
            ("高危安全二审 / 审 AGY 写的代码", "随时敲 /team-review → 仅本次只读调用 Codex（review_brief），最多报 5 条硬问题"),
            ("调开关：授权锁 / 门禁 / 派前确认 / 并发", "打开左侧 AGY × Codex Manager「策略与设置 → 授权与派单门禁」热改即生效"),
            ("审阅可读 Prompt / 抓偷懒 / 查越界", "看右侧 Codex Live 或内联条：授权来源、规格得分、越界标红与完整可读 Markdown 一目了然"),
        ],
    },
    {
        "id": "card2", "x": 738, "y": 792, "w": 708, "h": 512,
        "title": "v4 核心控制闭环：四层防自启动 × 协议 A 硬门禁 × 事后审计",
        "rows": [
            ("防自启动四层铁律（默认强制开启）", "Rule 禁令 + 8 工具描述警告 + 服务端 user_authorization 凭证硬拦截 + UI 授权来源徽章"),
            ("唯二显式授权白名单", "仅限①自然语言明确指定用 Codex 操作、②显式 /team 或 /team-review；其余情况 0 触发"),
            ("协议 A：底层 JSON 强锁 · 展示 100% 可读", "AGY 必填结构化 brief（禁止裸 prompt）；Server 质检后自动编译为整洁中文 Markdown"),
            ("反幻觉磁盘验真 + 反通配 Scope", "派发前实盘校验 code_anchors 路径存在；无理由写 * / . 或空泛占位符直接拒单（0 Codex 耗）"),
            ("派前人工确认门（brief_confirm_mode）", "可在设置切换 off（自动直派）/ large_only（默认：大档先确认）/ always（每次写任务先确认）"),
            ("Codex 严格按图施工 + 冲突熔断", "严禁推翻已拍板取舍或采用已排除方案；代码与规格冲突立即报「受阻熔断」交回 AGY 裁决"),
            ("事后 Scope 越界审计 + rework_brief 纠偏", "自动比对 changed_files 与白/黑名单抓越界；返工走结构化 rework_brief 精准修补（≤2 轮）"),
        ],
    },
    {
        "id": "card3", "x": 1470, "y": 792, "w": 654, "h": 512,
        "title": "图例与 v4 对 v3 的核心升级（2026-12-09）",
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
        '<text x="36" y="44" font-size="25" font-weight="700" fill="#0F172A">'
        "Antigravity + Codex 双 Agent 开发控制流（v4 · 显式授权锁 &amp; 结构化派单闭环）</text>"
    )
    parts.append(
        '<text x="36" y="70" font-size="13.2" fill="#64748B">'
        "绝对零自启动（仅自然语言明示 / /team / /team-review 放行） ｜ "
        "协议 A 结构化 brief 硬门禁 + 磁盘路径验真 ｜ "
        "自动编译整洁可读 Markdown ｜ 冲突熔断 + 事后 Scope 越界审计</text>"
    )
    parts.append(f'<line x1="36" y1="82" x2="{W - 36}" y2="82" stroke="#E2E8F0" stroke-width="1"/>')

    # Groups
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

    # Boxes
    for bid, x, y, w, h, kind, title, lines in BOXES:
        st = STYLES[kind]
        stroke_w = "2.1" if bid == "n_gate" else "1.6"
        parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" '
            f'fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="{stroke_w}"/>'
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
                f'<text x="{cx}" y="{y + 28}" text-anchor="middle" font-size="13.2" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            for idx, ln in enumerate(lines):
                parts.append(
                    f'<text x="{cx}" y="{y + 50 + idx * 19}" text-anchor="middle" font-size="11.2" '
                    f'fill="{st["sub"]}">{html.escape(ln)}</text>'
                )
        elif len(lines) == 3:
            parts.append(
                f'<text x="{cx}" y="{y + 26}" text-anchor="middle" font-size="13.2" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            for idx, ln in enumerate(lines):
                parts.append(
                    f'<text x="{cx}" y="{y + 49 + idx * 20}" text-anchor="middle" font-size="11.2" '
                    f'fill="{st["sub"]}">{html.escape(ln)}</text>'
                )
        else:
            parts.append(
                f'<text x="{cx}" y="{y + 25}" text-anchor="middle" font-size="13.2" '
                f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
            )
            for idx, ln in enumerate(lines):
                parts.append(
                    f'<text x="{cx}" y="{y + 49 + idx * 23}" text-anchor="middle" font-size="11.1" '
                    f'fill="{st["sub"]}">{html.escape(ln)}</text>'
                )

    # Gates
    for gid, x, y, w, h, kind, title, sub in GATES:
        st = STYLES[kind]
        cx, cy = x + w / 2, y + h / 2
        pts = f"{cx},{y} {x + w},{cy} {cx},{y + h} {x},{cy}"
        sw = "2.2" if kind == "auth" else "1.6"
        parts.append(
            f'<polygon points="{pts}" fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="{sw}"/>'
        )
        parts.append(
            f'<text x="{cx}" y="{cy - 3}" text-anchor="middle" font-size="12.6" '
            f'font-weight="700" fill="{st["title"]}">{html.escape(title)}</text>'
        )
        parts.append(
            f'<text x="{cx}" y="{cy + 16}" text-anchor="middle" font-size="10.6" '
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
        f'<line x1="{hp["x"] + 16}" y1="{hp["y"] + 40}" x2="{hp["x"] + hp["w"] - 16}" '
        f'y2="{hp["y"] + 40}" stroke="#FECACA" stroke-width="1"/>'
    )
    for idx, (k, v) in enumerate(hp["bullets"]):
        yy = hp["y"] + 68 + idx * 32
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
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.85"{dash_attr} '
            f'marker-end="url(#{mid})"/>'
        )
        if label and lpos:
            _render_multiline_text(parts, lpos[0], lpos[1], label, anchor=lalign, size=11.2, color=color)

    parts.append(f'<line x1="36" y1="772" x2="{W - 36}" y2="772" stroke="#E2E8F0" stroke-width="1"/>')

    # Bottom 3 Cards
    for card in BOTTOM_CARDS:
        x, y, w, h = card["x"], card["y"], card["w"], card["h"]
        st = STYLES["card"]
        parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" '
            f'fill="{st["fill"]}" stroke="{st["stroke"]}" stroke-width="1.4"/>'
        )
        parts.append(
            f'<text x="{x + 18}" y="{y + 29}" font-size="14.2" font-weight="700" '
            f'fill="{st["title"]}">{html.escape(card["title"])}</text>'
        )
        parts.append(
            f'<line x1="{x + 16}" y1="{y + 41}" x2="{x + w - 16}" y2="{y + 41}" '
            f'stroke="#E2E8F0" stroke-width="1"/>'
        )
        if not card.get("legend"):
            for idx, (k, v) in enumerate(card["rows"]):
                yy = y + 72 + idx * 62
                parts.append(
                    f'<text x="{x + 18}" y="{yy}" font-size="12.4" font-weight="700" fill="#1E3A8A">'
                    f"• {html.escape(k)}</text>"
                )
                parts.append(
                    f'<text x="{x + 30}" y="{yy + 20}" font-size="11.5" fill="#475569">'
                    f"{html.escape(v)}</text>"
                )
        else:
            lx1 = x + 20
            lx2 = x + 278
            arrow_items = [
                ("#475569", False, "主流程"),
                ("#16A34A", False, "质检放行 / 验收通过"),
                ("#DC2626", False, "显式授权 / 门禁拦截 / 返工纠偏"),
                ("#2563EB", True, "验收回流 / 跨会话接力"),
            ]
            for idx, (c, dsh, txt) in enumerate(arrow_items):
                yy = y + 70 + idx * 30
                da = ' stroke-dasharray="5 3"' if dsh else ""
                mid = "arr_" + c.lstrip("#")
                parts.append(
                    f'<line x1="{lx1}" y1="{yy}" x2="{lx1 + 44}" y2="{yy}" '
                    f'stroke="{c}" stroke-width="2"{da} marker-end="url(#{mid})"/>'
                )
                parts.append(
                    f'<text x="{lx1 + 54}" y="{yy + 4}" font-size="11.6" fill="#334155">{txt}</text>'
                )
            box_items = [
                ("ctrl",   "总控层 / 服务端硬门禁 / 越界审计"),
                ("agy",    "Antigravity 主导（单兵/控制者/验收）"),
                ("codex",  "Codex 按图施工 / 多开 / 高危二审"),
                ("user",   "用户动作 / 拍板 / 授权提交"),
                ("danger", "显式授权红闸门 / 断额度接力区"),
            ]
            for idx, (k, txt) in enumerate(box_items):
                yy = y + 56 + idx * 27
                bs = STYLES[k]
                parts.append(
                    f'<rect x="{lx2}" y="{yy}" width="26" height="16" rx="4" '
                    f'fill="{bs["fill"]}" stroke="{bs["stroke"]}" stroke-width="1.5"/>'
                )
                parts.append(
                    f'<text x="{lx2 + 34}" y="{yy + 12}" font-size="11.4" fill="#334155">{txt}</text>'
                )
            dy = y + 193
            bs = STYLES["gate"]
            parts.append(
                f'<polygon points="{lx2 + 13},{dy} {lx2 + 26},{dy + 9} {lx2 + 13},{dy + 18} {lx2},{dy + 9}" '
                f'fill="{bs["fill"]}" stroke="{bs["stroke"]}" stroke-width="1.5"/>'
            )
            parts.append(
                f'<text x="{lx2 + 34}" y="{dy + 13}" font-size="11.4" fill="#334155">条件决策闸门（分叉判断）</text>'
            )
            parts.append(
                f'<line x1="{x + 16}" y1="{y + 228}" x2="{x + w - 16}" y2="{y + 228}" '
                f'stroke="#E2E8F0" stroke-width="1"/>'
            )
            parts.append(
                f'<text x="{x + 20}" y="{y + 255}" font-size="13" font-weight="700" fill="#0F172A">'
                f"v4 对 v3 的核心升级（授权锁 + 协议 A 硬闭环）</text>"
            )
            diffs = [
                "① 零自启动铁律：Rule + 8 工具警告 + 服务端 user_authorization 硬门禁",
                "② 唯二准入白名单：自然语言明示用 Codex 或显式 /team / /team-review",
                "③ 协议 A 结构化 brief：写任务必填规格，服务端实盘验真代码锚点路径",
                "④ 底层 JSON · 展示可读：自动编译整洁中文 Markdown + 注入未提交文件红线",
                "⑤ 派前确认进设置（off / large_only / always）+ Codex 冲突熔断上报",
                "⑥ 事后 Scope 越界审计：自动比对改动与白/黑名单，异常标红 + rework_brief 纠偏",
                "⑦ UI 全入口展示授权来源、规格得分与越界徽章；可编辑源文件见 v4.drawio",
            ]
            for idx, nt in enumerate(diffs):
                parts.append(
                    f'<text x="{x + 20}" y="{y + 286 + idx * 29}" font-size="11.5" fill="#475569">'
                    f"{html.escape(nt)}</text>"
                )

    parts.append("</svg>")
    return "\n".join(parts)


def build_drawio() -> str:
    mxfile = ET.Element(
        "mxfile", host="app.diagrams.net", modified="2026-12-09T18:15:00.000Z",
        agent="Antigravity", version="24.7.17", type="device",
    )
    diagram = ET.SubElement(mxfile, "diagram", id="workflow-v4", name="Antigravity-Codex-v4")
    model = ET.SubElement(
        diagram, "mxGraphModel",
        dx="1560", dy="900", grid="1", gridSize="10", guides="1", tooltips="1",
        connect="1", arrows="1", fold="1", page="1", pageScale="1",
        pageWidth=str(W), pageHeight=str(H), math="0", shadow="0",
    )
    root = ET.SubElement(model, "root")
    ET.SubElement(root, "mxCell", id="0")
    ET.SubElement(root, "mxCell", id="1", parent="0")

    def add_vertex(cid: str, value: str, style: str, x: int, y: int, w: int, h: int) -> None:
        cell = ET.SubElement(root, "mxCell", id=cid, value=value, style=style, vertex="1", parent="1")
        ET.SubElement(cell, "mxGeometry", x=str(x), y=str(y), width=str(w), height=str(h), **{"as": "geometry"})

    add_vertex(
        "hdr_title",
        "<b>Antigravity + Codex 双 Agent 开发控制流（v4 · 显式授权锁 &amp; 结构化派单闭环）</b>",
        "text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;fontSize=22;fontColor=#0F172A;fontFamily=Microsoft YaHei;",
        36, 14, 1520, 34,
    )
    add_vertex(
        "hdr_sub",
        "绝对零自启动（仅自然语言明示 / /team / /team-review 放行） ｜ 协议 A 结构化 brief 硬门禁 + 磁盘路径验真 ｜ 自动编译可读 Markdown ｜ 冲突熔断 + 事后 Scope 越界审计",
        "text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;whiteSpace=wrap;fontSize=12;fontColor=#64748B;fontFamily=Microsoft YaHei;",
        36, 50, 2060, 24,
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
        sw = "2" if bid == "n_gate" else "1.5"
        style = (
            f"rounded=1;whiteSpace=wrap;html=1;arcSize=10;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth={sw};"
            f"fontSize=12.5;fontColor={st['title']};fontFamily=Microsoft YaHei;"
        )
        add_vertex(bid, val, style, x, y, w, h)

    for gid, x, y, w, h, kind, title, sub in GATES:
        st = STYLES[kind]
        val = f"<b>{title}</b><br/><font style='font-size:10px;color:{st['sub']}'>{sub}</font>"
        sw = "2" if kind == "auth" else "1.5"
        style = (
            f"rhombus;whiteSpace=wrap;html=1;"
            f"fillColor={st['fill']};strokeColor={st['stroke']};strokeWidth={sw};"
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
                "• <b>绿青框</b>：总控层 / 服务端硬门禁 / 越界审计 ｜ <b>蓝框</b>：AGY 主导<br/>"
                "• <b>紫框</b>：Codex 按图施工 / 二审 ｜ <b>灰框</b>：用户动作 ｜ <b>红菱形</b>：显式授权闸门<br/>"
                "• <b>绿线</b>：质检放行/通过 ｜ <b>红线</b>：授权/拦回/纠偏 ｜ <b>蓝虚线</b>：验收回流/接力<br/>"
                "<hr style='border:0;border-top:1px solid #E2E8F0;margin:6px 0;'/>"
                "<b>v4 对 v3 的核心升级（授权锁 + 协议 A 硬闭环）</b><br/>"
                "<span style='color:#475569'>"
                "① 零自启动铁律：Rule + 8 工具警告 + 服务端 user_authorization 硬门禁<br/>"
                "② 唯二准入白名单：自然语言明示用 Codex 或显式 /team / /team-review<br/>"
                "③ 协议 A 结构化 brief：写任务必填规格，服务端实盘验真代码锚点路径<br/>"
                "④ 底层 JSON · 展示可读：自动编译整洁中文 Markdown + 注入未提交文件红线<br/>"
                "⑤ 派前确认进设置（off / large_only / always）+ Codex 冲突熔断上报<br/>"
                "⑥ 事后 Scope 越界审计 + rework_brief 精准纠偏 + UI 溯源徽章</span>"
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
    with tempfile.TemporaryDirectory(prefix="agy-wf-v4-") as tmp:
        html_path = pathlib.Path(tmp) / "workflow-v4.html"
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
