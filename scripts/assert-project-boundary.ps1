[CmdletBinding()]
param(
  [switch]$SkipBranchCheck,
  [switch]$StrictBranchCheck
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$ConfigPath = Join-Path $ProjectRoot ".project-boundary.json"

function Normalize-PathValue {
  param([Parameter(Mandatory = $true)][string]$Value)
  return ([System.IO.Path]::GetFullPath($Value)).TrimEnd([char[]]@("\", "/")).ToLowerInvariant()
}

function Normalize-RemoteValue {
  param([string]$Value)
  if ([string]::IsNullOrWhiteSpace($Value)) { return "" }
  return $Value.Trim().TrimEnd("/")
}

function Fail-Boundary {
  param([string]$Message)
  throw "[project-boundary] $Message"
}

if (-not (Test-Path -LiteralPath $ConfigPath)) {
  Fail-Boundary "Missing .project-boundary.json at $ConfigPath."
}

$Config = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
$ExpectedRoot = Normalize-PathValue $Config.expectedRoot
$ScriptRoot = Normalize-PathValue $ProjectRoot
$CurrentRoot = Normalize-PathValue (Get-Location).Path

if ($Config.rootPolicy -ne "exact") {
  Fail-Boundary "Unsupported rootPolicy '$($Config.rootPolicy)'. This standalone project requires exact root execution."
}

if ($ScriptRoot -ne $ExpectedRoot) {
  Fail-Boundary "Script root '$ProjectRoot' does not match expected root '$($Config.expectedRoot)'."
}

if ($CurrentRoot -ne $ExpectedRoot) {
  Fail-Boundary "Current directory must be '$($Config.expectedRoot)'; current directory is '$((Get-Location).Path)'."
}

$GitRootRaw = (& git -C $ProjectRoot rev-parse --show-toplevel 2>$null)
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($GitRootRaw)) {
  Fail-Boundary "This folder is not an active Git repository."
}

if ((Normalize-PathValue $GitRootRaw) -ne $ExpectedRoot) {
  Fail-Boundary "Git root '$GitRootRaw' does not match expected root '$($Config.expectedRoot)'."
}

$PackagePath = Join-Path $ProjectRoot "package.json"
if (-not (Test-Path -LiteralPath $PackagePath)) {
  Fail-Boundary "Missing package.json at the project root."
}

$Package = Get-Content -LiteralPath $PackagePath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($Package.name -ne $Config.packageName) {
  Fail-Boundary "package.json name '$($Package.name)' does not match expected package '$($Config.packageName)'."
}

$RemoteNames = @((& git -C $ProjectRoot remote) -split '\r?\n' | Where-Object { $_ })
if ($RemoteNames.Count -eq 0) {
  Write-Warning "[project-boundary] No Git remote is configured yet. Add origin '$($Config.expectedRepository)' before the first push."
} elseif ($RemoteNames.Count -ne 1 -or $RemoteNames[0] -ne "origin") {
  Fail-Boundary "Expected either no Git remote or exactly one Git remote named origin; found '$($RemoteNames -join ', ')'."
} else {
  $RemoteUrl = (& git -C $ProjectRoot remote get-url origin 2>$null)
  if ((Normalize-RemoteValue $RemoteUrl) -ne (Normalize-RemoteValue $Config.expectedRepository)) {
    Fail-Boundary "origin remote '$RemoteUrl' does not match expected '$($Config.expectedRepository)'."
  }
}

if (-not $SkipBranchCheck) {
  $Branch = (& git -C $ProjectRoot branch --show-current 2>$null)
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($Branch)) {
    Fail-Boundary "Current branch is empty or detached; use a named branch before running guarded commands."
  }
  $Branch = $Branch.Trim()
  $ExpectedBranch = [string]$Config.expectedBranch
  if ([string]::IsNullOrWhiteSpace($ExpectedBranch)) {
    Fail-Boundary "Project boundary must define expectedBranch."
  }

  if ($StrictBranchCheck -and $Branch -ne $ExpectedBranch) {
    Fail-Boundary "Current branch '$Branch' does not match expected primary branch '$ExpectedBranch'."
  }

  $ExpectedUpstream = if ($StrictBranchCheck) { "origin/$ExpectedBranch" } else { "origin/$Branch" }
  if ($RemoteNames.Count -eq 0) {
    if ($StrictBranchCheck) {
      Fail-Boundary "No Git remote is configured; strict branch check expected upstream '$ExpectedUpstream'."
    }
    Write-Warning "[project-boundary] Branch '$Branch' has no upstream yet. Set $ExpectedUpstream before pushing."
  } else {
    $PreviousErrorActionPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
      $Upstream = (& git -C $ProjectRoot rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>$null)
      $UpstreamExitCode = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $PreviousErrorActionPreference
    }
    if ($UpstreamExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($Upstream)) {
      if ($StrictBranchCheck) {
        Fail-Boundary "Branch '$Branch' has no upstream; strict branch check expected '$ExpectedUpstream'."
      }
      Write-Warning "[project-boundary] Branch '$Branch' has no upstream yet. Set $ExpectedUpstream before pushing."
    } elseif ($Upstream.Trim() -ne $ExpectedUpstream) {
      Fail-Boundary "Current branch upstream '$($Upstream.Trim())' does not match expected '$ExpectedUpstream'."
    }
  }
}

$Parent = Split-Path -Parent $ProjectRoot
while (-not [string]::IsNullOrWhiteSpace($Parent)) {
  if (Test-Path -LiteralPath (Join-Path $Parent ".git")) {
    Fail-Boundary "Parent folder '$Parent' contains a .git directory and could capture unrelated projects."
  }
  $NextParent = Split-Path -Parent $Parent
  if ($NextParent -eq $Parent) { break }
  $Parent = $NextParent
}

$GitDirRaw = (& git -C $ProjectRoot rev-parse --git-dir)
if ([System.IO.Path]::IsPathRooted($GitDirRaw)) {
  $GitDir = $GitDirRaw
} else {
  $GitDir = Join-Path $ProjectRoot $GitDirRaw
}

$ManagedPrePushMarker = "medications managed pre-push guard"
foreach ($HookName in @("post-commit", "post-merge", "pre-push")) {
  $HookPath = Join-Path (Join-Path $GitDir "hooks") $HookName
  if (Test-Path -LiteralPath $HookPath) {
    if ($HookName -eq "pre-push") {
      $HookText = Get-Content -LiteralPath $HookPath -Raw -Encoding UTF8
      if ($HookText.Contains($ManagedPrePushMarker) -and $HookText.Contains("scripts/git-pre-push-guard.cjs")) {
        continue
      }
    }
    Fail-Boundary "Active Git hook is not allowed: .git/hooks/$HookName."
  }
}

$NestedGit = New-Object System.Collections.Generic.List[string]
$SkipDirs = @(".git", "node_modules", "dist", "build", "out", "coverage", ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", "tmp", "test-results")
$Stack = New-Object System.Collections.Generic.Stack[string]
$Stack.Push($ProjectRoot)
while ($Stack.Count -gt 0) {
  $Current = $Stack.Pop()
  foreach ($Dir in Get-ChildItem -LiteralPath $Current -Force -Directory -ErrorAction SilentlyContinue) {
    if ($SkipDirs -contains $Dir.Name -or $Dir.Name.StartsWith("playwright-report")) { continue }
    $ChildGit = Join-Path $Dir.FullName ".git"
    if (Test-Path -LiteralPath $ChildGit) {
      $NestedGit.Add($Dir.FullName)
      continue
    }
    $Stack.Push($Dir.FullName)
  }
}

if ($NestedGit.Count -gt 0) {
  Fail-Boundary "Nested Git repositories are not allowed: $($NestedGit -join ', ')."
}

foreach ($ForeignPath in @($Config.knownForeignProjectPaths)) {
  if ([string]::IsNullOrWhiteSpace($ForeignPath)) { continue }
  $NormalizedForeign = Normalize-PathValue $ForeignPath
  if ($NormalizedForeign -eq $ExpectedRoot -or $NormalizedForeign.StartsWith("$ExpectedRoot\")) {
    Fail-Boundary "Known foreign project path '$ForeignPath' is inside the active project root."
  }
}

$TrackedFiles = @((& git -C $ProjectRoot ls-files -z) -split "`0" | Where-Object { $_ })
$StalePatterns = @(
  ("BigSimmo" + "/" + "prescribing"),
  ("prescribing" + ".git"),
  ("prescribing-main" + ".zip"),
  ("github" + "-sync"),
  ("clinical-drug-guide" + "-smart-intake")
)

$TextExtensions = @(".md", ".txt", ".json", ".yml", ".yaml", ".ps1", ".mjs", ".js", ".ts", ".tsx", ".html", ".css", ".toml", ".npmrc")
$StaleFindings = New-Object System.Collections.Generic.List[string]
foreach ($RelativePath in $TrackedFiles) {
  $NormalizedRelative = $RelativePath -replace "\\", "/"
  if ($NormalizedRelative -eq ".project-boundary.json") { continue }
  $Extension = [System.IO.Path]::GetExtension($NormalizedRelative).ToLowerInvariant()
  if ($TextExtensions -notcontains $Extension) { continue }
  $FullPath = Join-Path $ProjectRoot $RelativePath
  if (-not (Test-Path -LiteralPath $FullPath)) { continue }
  $Item = Get-Item -LiteralPath $FullPath
  if ($Item.Length -gt 2000000) { continue }
  $Text = Get-Content -LiteralPath $FullPath -Raw -Encoding UTF8
  foreach ($Pattern in $StalePatterns) {
    if ($Text.Contains($Pattern)) {
      $StaleFindings.Add("$NormalizedRelative contains '$Pattern'")
    }
  }
}

if ($StaleFindings.Count -gt 0) {
  Fail-Boundary "Stale foreign repository references found in active files: $($StaleFindings -join '; ')."
}

Write-Host "[project-boundary] OK: $($Config.projectId) at $($Config.expectedRoot)"
