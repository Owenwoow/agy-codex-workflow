<#
.SYNOPSIS
    Install, migrate, sync, or uninstall the agy-codex-workflow All-in-One Antigravity Plugin.
.DESCRIPTION
    Copies the repository's plugin directory to ~/.gemini/config/plugins/agy-codex-workflow
    (real directory copy is used by default because Antigravity on Windows skips directory
    junctions during plugin discovery). Optionally backs up and migrates legacy standalone
    codex MCP entry and loose rules/skills to avoid duplicates, and syncs Codex-side handoff
    skills to ~/.codex/skills/.
#>
[CmdletBinding()]
param(
    [switch]$DryRun,
    [switch]$Junction,
    [switch]$MigrateLegacy,
    [switch]$SyncCodex,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$PluginSource = Join-Path $RepoRoot 'plugin'
$CodexSource = Join-Path $RepoRoot 'codex'
$CodexSkillSource = Join-Path $CodexSource 'skills'
$CodexRulesTemplate = Join-Path $CodexSource 'AGENTS-collab-sections.md'
$GeminiConfig = Join-Path $HOME '.gemini\config'
$PluginsDir = Join-Path $GeminiConfig 'plugins'
$PluginTarget = Join-Path $PluginsDir 'agy-codex-workflow'
$BackupRoot = Join-Path $GeminiConfig ("backups\agy-codex-workflow-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$CodexSkillsDir = Join-Path $HOME '.codex\skills'

$ManagedSkills = @(
    'dev-ask', 'dev-background', 'dev-handoff', 'dev-init',
    'dev-task', 'solo', 'team', 'team-review'
)
$LegacyRuleFile = Join-Path $GeminiConfig 'rules\dual-agent-gate.md'
$McpConfigFile = Join-Path $GeminiConfig 'mcp_config.json'

function Write-Action([string]$Message) {
    if ($DryRun) {
        Write-Host "[DRY-RUN] $Message" -ForegroundColor Cyan
    } else {
        Write-Host "[APPLY]   $Message" -ForegroundColor Green
    }
}

function Ensure-BackupDir {
    if (-not $DryRun -and -not (Test-Path $BackupRoot)) {
        New-Item -ItemType Directory -Force -Path $BackupRoot | Out-Null
    }
}

function Remove-LinkOrDir([string]$Path) {
    if (-not (Test-Path $Path)) { return }
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        # Remove directory junction without touching target contents
        cmd /c rmdir "`"$Path`"" | Out-Null
    } else {
        Remove-Item -LiteralPath $Path -Recurse -Force
    }
}

if ($Uninstall) {
    if (Test-Path $PluginTarget) {
        Write-Action "Remove installed plugin at $PluginTarget"
        if (-not $DryRun) { Remove-LinkOrDir $PluginTarget }
    } else {
        Write-Host "Plugin is not installed at $PluginTarget." -ForegroundColor Yellow
    }
    Write-Host "Done. If you previously used -MigrateLegacy, your original configs are preserved under $GeminiConfig\backups\." -ForegroundColor Cyan
    exit 0
}

# Preflight validation
foreach ($required in @('plugin.json', 'mcp_config.json', 'rules\AGENTS.md', 'server\run_server.py', 'ui\dist\sidebar.html', 'ui\dist\dashboard.html', 'ui\dist\card.html')) {
    $full = Join-Path $PluginSource $required
    if (-not (Test-Path $full)) {
        throw "Missing required plugin artifact: $full"
    }
}
if ($SyncCodex -and -not (Test-Path -LiteralPath $CodexSkillSource -PathType Container)) {
    throw "Missing Codex skills directory: $CodexSkillSource"
}

# 1. Install plugin (real directory copy by default so Antigravity on Windows discovers it reliably)
if (-not (Test-Path $PluginsDir)) {
    Write-Action "Create plugins directory: $PluginsDir"
    if (-not $DryRun) { New-Item -ItemType Directory -Force -Path $PluginsDir | Out-Null }
}

if ($Junction) {
    if (Test-Path $PluginTarget) {
        Write-Action "Replace existing plugin install at $PluginTarget"
        if (-not $DryRun) { Remove-LinkOrDir $PluginTarget }
    }
    Write-Action "Create directory junction $PluginTarget -> $PluginSource"
    if (-not $DryRun) {
        New-Item -ItemType Junction -Path $PluginTarget -Target $PluginSource | Out-Null
    }
} else {
    if (Test-Path $PluginTarget) {
        $existingItem = Get-Item -LiteralPath $PluginTarget -Force
        if ($existingItem.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            Write-Action "Remove existing junction at $PluginTarget"
            if (-not $DryRun) { Remove-LinkOrDir $PluginTarget }
        }
    }
    Write-Action "Sync plugin bundle to $PluginTarget (excluding ui\node_modules and __pycache__)"
    if (-not $DryRun) {
        New-Item -ItemType Directory -Force -Path $PluginTarget | Out-Null
        $robocopyArgs = @(
            $PluginSource, $PluginTarget, '/MIR',
            '/XD', 'node_modules', '__pycache__', '.pytest_cache',
            '/NFL', '/NDL', '/NJH', '/NJS', '/NP'
        )
        & robocopy @robocopyArgs | Out-Null
        if ($LASTEXITCODE -ge 8) {
            throw "robocopy failed with exit code $LASTEXITCODE"
        }
        $global:LASTEXITCODE = 0
    }
}

# 2. Optional legacy migration (with automatic timestamped backup)
if ($MigrateLegacy) {
    if (Test-Path $McpConfigFile) {
        $rawJson = Get-Content -LiteralPath $McpConfigFile -Raw -Encoding UTF8
        $cfg = $rawJson | ConvertFrom-Json
        if ($cfg.mcpServers -and ($cfg.mcpServers.PSObject.Properties.Name -contains 'codex')) {
            $codexEntry = $cfg.mcpServers.codex
            if ($codexEntry.enabled -ne $false) {
                Write-Action "Backup $McpConfigFile to $BackupRoot and disable legacy standalone 'codex' MCP server"
                if (-not $DryRun) {
                    Ensure-BackupDir
                    Copy-Item -LiteralPath $McpConfigFile (Join-Path $BackupRoot 'mcp_config.json') -Force
                    $codexEntry.enabled = $false
                    $outJson = $cfg | ConvertTo-Json -Depth 20
                    [IO.File]::WriteAllText($McpConfigFile, $outJson + "`n", (New-Object Text.UTF8Encoding($false)))
                }
            } else {
                Write-Host "[SKIP]    Legacy standalone 'codex' MCP server is already disabled." -ForegroundColor DarkGray
            }
        }
    }

    if (Test-Path $LegacyRuleFile) {
        Write-Action "Backup & remove superseded loose rule $LegacyRuleFile"
        if (-not $DryRun) {
            Ensure-BackupDir
            New-Item -ItemType Directory -Force -Path (Join-Path $BackupRoot 'rules') | Out-Null
            Copy-Item -LiteralPath $LegacyRuleFile (Join-Path $BackupRoot 'rules\dual-agent-gate.md') -Force
            Remove-Item -LiteralPath $LegacyRuleFile -Force
        }
    }

    foreach ($skill in $ManagedSkills) {
        $looseSkill = Join-Path $GeminiConfig "skills\$skill"
        if (Test-Path $looseSkill) {
            Write-Action "Backup & remove superseded loose skill $looseSkill"
            if (-not $DryRun) {
                Ensure-BackupDir
                $bakSkillParent = Join-Path $BackupRoot 'skills'
                New-Item -ItemType Directory -Force -Path $bakSkillParent | Out-Null
                Copy-Item -LiteralPath $looseSkill -Destination (Join-Path $bakSkillParent $skill) -Recurse -Force
                Remove-LinkOrDir $looseSkill
            }
        }
    }
}

# 3. Optional Codex-side skill sync (~/.codex/skills/)
if ($SyncCodex) {
    if (-not (Test-Path $CodexSkillsDir)) {
        Write-Action "Create Codex skills directory: $CodexSkillsDir"
        if (-not $DryRun) { New-Item -ItemType Directory -Force -Path $CodexSkillsDir | Out-Null }
    }
    foreach ($dir in (Get-ChildItem -LiteralPath $CodexSkillSource -Directory)) {
        $dst = Join-Path $CodexSkillsDir $dir.Name
        Write-Action "Sync Codex skill $($dir.Name) -> $dst"
        if (-not $DryRun) {
            if (Test-Path $dst) {
                Ensure-BackupDir
                $codexBak = Join-Path $BackupRoot 'codex-skills'
                New-Item -ItemType Directory -Force -Path $codexBak | Out-Null
                Copy-Item -LiteralPath $dst -Destination (Join-Path $codexBak $dir.Name) -Recurse -Force
                Remove-LinkOrDir $dst
            }
            Copy-Item -LiteralPath $dir.FullName -Destination $dst -Recurse -Force
        }
    }
}

Write-Host ""
# 4. Advisory environment hygiene checks (non-destructive)
$GlobalAgentsSkills = Join-Path $HOME '.agents\skills'
if (Test-Path $GlobalAgentsSkills) {
    $conflicts = @()
    foreach ($skill in $ManagedSkills) {
        if (Test-Path (Join-Path $GlobalAgentsSkills $skill)) {
            $conflicts += $skill
        }
    }
    if ($conflicts.Count -gt 0) {
        Write-Host "[WARN]    Detected duplicate skills under $GlobalAgentsSkills`: $($conflicts -join ', ')" -ForegroundColor Yellow
        Write-Host "          Consider backing up/removing duplicates to avoid loading stale instructions." -ForegroundColor Yellow
    }
}

$CodexAgentsFile = Join-Path $HOME '.codex\AGENTS.md'
if (Test-Path $CodexAgentsFile) {
    $codexAgentsRaw = Get-Content -LiteralPath $CodexAgentsFile -Raw -Encoding UTF8
    if ($codexAgentsRaw -match '\[Orchestrated Task Brief\]' -and $codexAgentsRaw -notmatch '\[AGY-Codex Runtime Context\]') {
        Write-Host "[WARN]    $CodexAgentsFile Section 8 still uses legacy v4 [Orchestrated Task Brief] rules." -ForegroundColor Yellow
        Write-Host "          Update Section 8 from $CodexRulesTemplate so Codex starts autonomously on v5 prompts." -ForegroundColor Yellow
    }
}

if ($DryRun) {
    Write-Host "Dry-run completed. Re-run without -DryRun to apply." -ForegroundColor Cyan
} else {
    Write-Host "Installed agy-codex-workflow plugin to $PluginTarget." -ForegroundColor Green
    if (Test-Path $BackupRoot) {
        Write-Host "Backup saved at: $BackupRoot" -ForegroundColor Yellow
    }
    Write-Host "Next: refresh/restart MCP Server in Antigravity Customizations to load v5 tools and UI." -ForegroundColor Cyan
}
