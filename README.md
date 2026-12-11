# AGY × Codex Workflow

在 Antigravity 中确认开发需求，按需交给本机 Codex 实现，并在同一处跟踪执行和验收。项目以 Windows 上的 Antigravity 2.0 插件形式安装，内置协作规则、指令、Python MCP 服务和三个任务界面。

## 快速开始

需要 Windows、Antigravity 2.0、命令行可用的 `python`（3.11+）和已登录的本机 Codex CLI。下载或克隆本仓库，在仓库根目录打开 PowerShell。安装包已包含三个 UI 页面，可以直接安装。

```powershell
# 预览安装
powershell -ExecutionPolicy Bypass -File .\scripts\install_plugin.ps1 -DryRun

# 安装到当前用户的 Antigravity 配置目录
powershell -ExecutionPolicy Bypass -File .\scripts\install_plugin.ps1
```

安装后，在 Antigravity 的 **Customizations → MCP Servers** 刷新 MCP，或重启 Antigravity。打开一个项目，在对话中输入 `/dev-ask` 开始澄清需求，确认后输入 `/team` 交给 Codex。

### 迁移、更新和卸载

| 操作 | 安装脚本参数 |
| --- | --- |
| 从独立 `codex` MCP 迁移 | `-MigrateLegacy`。脚本会备份并停用旧的 `codex` MCP 配置，同时备份并移除旧版同名规则和技能。 |
| 把交接和背景摘要技能同步给 Codex | `-SyncCodex`。脚本会备份 `~/.codex/skills/` 中被替换的同名技能。可按需将 [协作规则模板](codex/AGENTS-collab-sections.md) 手动合入 `~/.codex/AGENTS.md`。 |
| 更新插件 | 获取新版仓库后重新运行安装脚本，再刷新 MCP。 |
| 卸载插件 | `-Uninstall`。移除 Antigravity 中的插件目录。旧配置的备份可在 `~/.gemini/config/backups/` 中找到，已同步的 Codex 技能仍在 `~/.codex/skills/`。 |

迁移或同步前，可将对应参数和 `-DryRun` 一起使用。

## 使用方式

| 指令 | 用途 |
| --- | --- |
| `/dev-ask` | 在 Antigravity 中澄清目标、约束和验收标准。 |
| `/dev-task` | 让 Antigravity 独立实现已确认的需求。 |
| `/team` | 开启当前会话的协作模式。Antigravity 将已确认的需求交给 Codex，在实现后核对差异和验收项。 |
| `/team-review` | 请 Codex 对当前改动做一次只读审查。 |
| `/solo` | 退出协作模式，恢复 Antigravity 单独执行。 |
| `/dev-handoff` | 将断点写到 `~/.agents/handoffs/<项目名>/ACTIVE.md`，供另一个会话或 Agent 接手。 |

默认由 Antigravity 独立工作。Codex 派单默认要求用户通过协作指令或自然语言明确授权。派单后会话中可看到内联任务卡，可在 **Codex Live** 跟踪进度，也可在 **AGY × Codex Manager** 查看历史记录和设置。

![Antigravity 与 Codex 的需求确认、授权派单和验收流程](docs/workflow/workflow.png)

[当前工作流说明](docs/workflow/README.md) · [可编辑流程图](docs/workflow/workflow.drawio) · [v1–v4 历史归档](docs/archive/README.md)

## 项目目录

```text
agy-codex-workflow/
├── plugin/                # Antigravity 插件目录，安装脚本将它复制到 Antigravity
│   ├── plugin.json        # 插件清单
│   ├── mcp_config.json    # MCP 服务启动配置
│   ├── assets/            # 插件图标
│   ├── rules/             # Antigravity 默认工作模式和派单规则
│   ├── skills/            # 开发、协作、审查和交接指令
│   ├── server/            # Python MCP 服务、Codex 客户端和测试
│   ├── ui/                # React / TypeScript 源码、测试和 dist/ 安装产物
│   └── licenses/          # 随插件分发的上游许可声明
├── codex/                 # 可选的 Codex 侧协作规则和交接技能
├── scripts/               # Windows 安装脚本和当前流程图生成脚本
└── docs/
    ├── workflow/          # 当前流程说明、可编辑图和 PNG
    └── archive/           # 按 v1–v4 保存各版说明、图和生成脚本
```

## 本地开发

从仓库根目录运行后端单元测试和本机 Codex 连接自检。

```powershell
Push-Location .\plugin\server
python -m unittest discover -s tests
python run_server.py --doctor
Pop-Location
```

修改 UI 时需要 Node.js 22.13+ 和 npm。构建会更新随插件安装的 `plugin/ui/dist/`。

```powershell
Push-Location .\plugin\ui
npm ci
npm run typecheck
npm test
npm run build
Pop-Location
```

当前流程图可用 `python .\scripts\build_workflow_diagram.py` 重新生成。在 Windows 上，PNG 渲染需要 Chrome 或 Edge。

## 上游来源

MCP 服务及部分界面源自 [antigravity-codex-mcp](https://github.com/poliucode/antigravity-codex-mcp)。上游的 MIT 许可原文随插件分发。 [上游许可声明](plugin/licenses/antigravity-codex-mcp.txt)
