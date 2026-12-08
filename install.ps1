<#
.SYNOPSIS
    One-command install of the dsh-plugins packages into a DeepSeek Harness profile.

.DESCRIPTION
    Clones (or updates) https://github.com/github-yousen/dsh-plugins into
    $DSH_PLUGINS_DIR (default: ~/.dsh-plugins), then installs the selected
    packages with `dsh plugin --profile <profile> add <local path>`.

    A local-path install is a pnpm link: no GitHub access is needed after the
    clone, no commit pinning, and no build-script approval. Updating later is
    `git -C ~/.dsh-plugins pull` followed by a DSH restart.

.PARAMETER All
    Install every package.

.PARAMETER Packages
    Comma-separated package directory names, e.g. session-bridge,learning-quiz.

.PARAMETER Profile
    DSH profile to install into. Defaults to desktop, then web, then the only
    existing profile.

.PARAMETER Dir
    Where to clone the repository. Defaults to $env:DSH_PLUGINS_DIR, then ~/.dsh-plugins.

.PARAMETER Ref
    Git ref to check out. Defaults to main.

.PARAMETER List
    Print the available packages and exit.

.EXAMPLE
    irm https://raw.githubusercontent.com/github-yousen/dsh-plugins/main/install.ps1 | iex

.EXAMPLE
    .\install.ps1 -All -Profile desktop

.EXAMPLE
    .\install.ps1 -Packages session-bridge,learning-quiz -Profile web
#>
[CmdletBinding()]
param(
    [switch]$All,
    [string[]]$Packages,
    [string]$Profile,
    [string]$Dir,
    [string]$Ref = 'main',
    [switch]$List
)

$ErrorActionPreference = 'Stop'
$RepoUrl = 'https://github.com/github-yousen/dsh-plugins.git'

# name -> one-line description, kept in sync with README.md
$Catalog = [ordered]@{
    'workbuddy-browser' = 'Drive your logged-in Chrome/Edge through the WorkBuddy extension (Windows only)'
    'novel-mode'        = 'Novel Mode: deterministic novel-writing engine (needs pwsh + python)'
    'session-bridge'    = 'Read-only bridge for local CodeBuddy/WorkBuddy/Codex/Claude Code conversations'
    'cb-model-sync'     = 'Aggregate and deduplicate the Buddy products model catalogs into DSH'
    'superagent-lite'   = 'Sidebar Superagent panel: one worker session per task, one router session'
    'learning-quiz'     = 'Interactive multiple-choice quiz card rendered inside an answer'
    'force-steer'       = 'Make an inserted prompt interrupt the running turn instead of waiting for the step'
    'one-liner'         = 'Close every answer with a one-sentence summary bubble'
    'nu-executor'       = 'Replace the command-line backend with Nushell (needs nu installed)'
}

function Write-Step([string]$Text) { Write-Host "==> $Text" -ForegroundColor Cyan }
function Write-Warn2([string]$Text) { Write-Host "!!  $Text" -ForegroundColor Yellow }
function Fail([string]$Text) { Write-Host "xx  $Text" -ForegroundColor Red; exit 1 }

if ($List) {
    Write-Host 'Available packages:'
    foreach ($key in $Catalog.Keys) { Write-Host ("  {0,-20} {1}" -f $key, $Catalog[$key]) }
    exit 0
}

if (-not $All -and -not $Packages) {
    Write-Host 'dsh-plugins installer'
    Write-Host ''
    Write-Host 'Available packages:'
    $i = 1
    $names = @($Catalog.Keys)
    foreach ($key in $names) { Write-Host ("  [{0}] {1,-20} {2}" -f $i, $key, $Catalog[$key]); $i++ }
    Write-Host '  [a] all of them'
    Write-Host ''
    $answer = Read-Host 'Which ones? (e.g. 1,3 or a)'
    if ([string]::IsNullOrWhiteSpace($answer)) { Fail 'nothing selected' }
    if ($answer.Trim() -eq 'a') {
        $All = $true
    } else {
        $Packages = @()
        foreach ($part in ($answer -split ',')) {
            $token = $part.Trim()
            if ($token -match '^\d+$') {
                $index = [int]$token - 1
                if ($index -lt 0 -or $index -ge $names.Count) { Fail "no package #$token" }
                $Packages += $names[$index]
            } elseif ($token) {
                $Packages += $token
            }
        }
    }
}

$selected = if ($All) { @($Catalog.Keys) } else { @($Packages | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }
if (-not $selected.Count) { Fail 'nothing selected' }

$unknown = @($selected | Where-Object { -not $Catalog.Contains($_) })
if ($unknown.Count) { Fail ("unknown package(s): " + ($unknown -join ', ') + "  (run with -List)") }
$selected = @($selected | Select-Object -Unique)

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Fail 'git is required but was not found on PATH' }

# Locate the dsh CLI. Desktop ships one; a PATH copy wins when present.
$dsh = (Get-Command dsh -ErrorAction SilentlyContinue).Source
if (-not $dsh) {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js'),
        'D:\app\dsh\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js'
    )
    $found = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($found) { $dsh = $found }
}
if (-not $dsh) {
    Fail 'the dsh CLI was not found. Install DeepSeek Harness Desktop, or put dsh on PATH, then run this again.'
}

# Resolve the target profile.
if (-not $Profile) {
    $profilesRoot = Join-Path $env:USERPROFILE '.dsh\profiles'
    $existing = @()
    if (Test-Path $profilesRoot) { $existing = @(Get-ChildItem $profilesRoot -Directory | Select-Object -ExpandProperty Name) }
    foreach ($candidate in @('desktop', 'web')) {
        if ($existing -contains $candidate) { $Profile = $candidate; break }
    }
    if (-not $Profile -and $existing.Count -eq 1) { $Profile = $existing[0] }
    if (-not $Profile) { $Profile = 'desktop' }
    Write-Warn2 "no -Profile given; using '$Profile'"
}

if (-not $Dir) { $Dir = if ($env:DSH_PLUGINS_DIR) { $env:DSH_PLUGINS_DIR } else { Join-Path $env:USERPROFILE '.dsh-plugins' } }

# Clone or update.
if (Test-Path (Join-Path $Dir '.git')) {
    Write-Step "updating $Dir"
    git -C $Dir fetch --depth 1 origin $Ref
    if ($LASTEXITCODE -ne 0) { Fail 'git fetch failed' }
    git -C $Dir checkout -q FETCH_HEAD
    if ($LASTEXITCODE -ne 0) { Fail 'git checkout failed' }
} elseif (Test-Path $Dir) {
    Fail "$Dir exists but is not a git checkout; remove it or pass -Dir"
} else {
    Write-Step "cloning into $Dir"
    git clone --depth 1 --branch $Ref $RepoUrl $Dir
    if ($LASTEXITCODE -ne 0) { Fail 'git clone failed' }
}

function Invoke-DshPlugin([string[]]$Arguments) {
    if ($dsh -like '*.js') {
        & node $dsh plugin --profile $Profile @Arguments
    } else {
        & $dsh plugin --profile $Profile @Arguments
    }
    return $LASTEXITCODE
}

$failed = @()
foreach ($name in $selected) {
    $path = Join-Path $Dir "packages\$name"
    if (-not (Test-Path (Join-Path $path 'package.json'))) { Fail "package directory missing: $path" }
    Write-Step "installing $name into profile '$Profile'"
    $code = Invoke-DshPlugin @('add', $path)
    if ($code -eq 0) {
        Write-Host "    ok" -ForegroundColor Green
    } else {
        Write-Warn2 "    failed (exit $code); see the diagnostics path dsh printed above"
        $failed += $name
    }
}

Write-Host ''
if ($failed.Count) {
    Write-Warn2 ("failed: " + ($failed -join ', '))
    Write-Warn2 'A git-hosted install may need a build-script approval in the profile pnpm-workspace.yaml; a local path install never does.'
    exit 1
}
Write-Host 'Done. Restart DeepSeek Harness so the bundle layers are composed.' -ForegroundColor Green
Write-Host "Update later with:  git -C `"$Dir`" pull"
