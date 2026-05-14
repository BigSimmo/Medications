param(
  [string]$Message = "",
  [string]$RemoteUrl = "https://github.com/BigSimmo/medication-app-clean.git",
  [string]$Branch = "main",
  [switch]$SkipVerify,
  [switch]$AllowDatabaseFiles
)

$ErrorActionPreference = "Stop"

$ExpectedProjectRoot = "C:\Dev\Apps\Medication-App-Clean"
$ExpectedRemoteUrl = "https://github.com/BigSimmo/medication-app-clean.git"

function Write-Step([string]$Text) {
  Write-Host ""
  Write-Host "==> $Text" -ForegroundColor Cyan
}

function Require-Command([string]$Name) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Required command '$Name' was not found on PATH."
  }
}

function Normalize-PathForCheck([string]$Value) {
  return ([System.IO.Path]::GetFullPath($Value) -replace "\\", "/").TrimEnd("/").ToLowerInvariant()
}

function Get-GitOutput([string[]]$GitArgs) {
  $previousErrorActionPreference = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $output = & git @GitArgs 2>&1
  $exitCode = $LASTEXITCODE
  $ErrorActionPreference = $previousErrorActionPreference
  if ($exitCode -ne 0) {
    throw "git $($GitArgs -join ' ') failed: $($output -join "`n")"
  }
  return ($output -join "`n").Trim()
}

function Invoke-Npm([string[]]$NpmArgs) {
  & npm @NpmArgs
  if ($LASTEXITCODE -ne 0) {
    throw "npm $($NpmArgs -join ' ') failed with exit code $LASTEXITCODE."
  }
}

function Assert-RepositoryIdentity {
  if ($RemoteUrl -ne $ExpectedRemoteUrl) {
    throw "Refusing to publish to '$RemoteUrl'. This repository may only publish to '$ExpectedRemoteUrl'."
  }

  if ($Branch -ne "main") {
    throw "Refusing to publish branch '$Branch'. This repository publishes only from main."
  }

  $scriptProjectRoot = Split-Path -Parent $PSScriptRoot
  if ((Normalize-PathForCheck $scriptProjectRoot) -ne (Normalize-PathForCheck $ExpectedProjectRoot)) {
    throw "Publish script must be run from '$ExpectedProjectRoot'. Current script root is '$scriptProjectRoot'."
  }

  Set-Location $scriptProjectRoot

  if (-not (Test-Path -LiteralPath ".git")) {
    throw "Refusing to initialise Git here. Clone '$ExpectedRemoteUrl' into '$ExpectedProjectRoot' first."
  }

  $repoRoot = Get-GitOutput @("rev-parse", "--show-toplevel")
  if ((Normalize-PathForCheck $repoRoot) -ne (Normalize-PathForCheck $ExpectedProjectRoot)) {
    throw "Git root '$repoRoot' is not the expected repository root '$ExpectedProjectRoot'."
  }

  $remotes = @(Get-GitOutput @("remote") -split "`n" | Where-Object { $_.Trim() })
  if ($remotes.Count -ne 1 -or $remotes[0].Trim() -ne "origin") {
    throw "Expected exactly one Git remote named origin; found: $($remotes -join ', ')."
  }

  $existingRemote = Get-GitOutput @("remote", "get-url", "origin")
  if ($existingRemote -ne $ExpectedRemoteUrl) {
    throw "origin is '$existingRemote', expected '$ExpectedRemoteUrl'. Refusing to retarget automatically."
  }

  $currentBranch = Get-GitOutput @("branch", "--show-current")
  if ($currentBranch -ne "main") {
    throw "Current branch is '$currentBranch'. Switch to main before publishing."
  }

  $upstream = Get-GitOutput @("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")
  if ($upstream -ne "origin/main") {
    throw "main must track origin/main before publishing; found '$upstream'."
  }
}

Require-Command git
Require-Command npm

Assert-RepositoryIdentity

Write-Step "Running repository isolation audit"
Invoke-Npm @("run", "repo:audit")

if (-not $SkipVerify) {
  Write-Step "Running verification before publish"
  Invoke-Npm @("run", "check")
} else {
  Write-Step "Skipping verification because -SkipVerify was supplied"
}

Write-Step "Fetching origin/main"
Get-GitOutput @("fetch", "origin", "main") | Out-Null

$localHead = Get-GitOutput @("rev-parse", "HEAD")
$remoteHead = Get-GitOutput @("rev-parse", "origin/main")
if ($localHead -ne $remoteHead) {
  throw "Local HEAD '$localHead' does not match origin/main '$remoteHead'. Pull/rebase intentionally before publishing."
}

Write-Step "Staging changes"
Get-GitOutput @("add", "-A") | Out-Null

$stagedFiles = @(Get-GitOutput @("diff", "--cached", "--name-only") -split "`n" | Where-Object { $_.Trim() })
if ($stagedFiles.Count -eq 0) {
  Write-Host "No changes to publish."
  exit 0
}

$blockedPatterns = @(
  '(^|/)\.env($|\.)',
  '\.sql\.gz$',
  '\.dump$',
  '\.backup$',
  'database-dump\.sql\.gz$',
  '(^|/)node_modules/',
  '(^|/)\.tools/',
  '(^|/)dist/',
  '\.tsbuildinfo$',
  '(^|/)playwright-report',
  '(^|/)test-results'
)

if (-not $AllowDatabaseFiles) {
  $blocked = @()
  foreach ($file in $stagedFiles) {
    $normalised = $file -replace "\\", "/"
    if ($normalised -match '^deploy/[^/]+\.sql$') {
      continue
    }
    if ($normalised -eq ".env.example" -or $normalised -match '/\.env\.example$') {
      continue
    }
    foreach ($pattern in $blockedPatterns) {
      if ($normalised -match $pattern) {
        $blocked += $file
        break
      }
    }
  }

  if ($blocked.Count -gt 0) {
    & git reset -- $blocked | Out-Null
    throw "Refusing to commit database/secret/build files: $($blocked -join ', ')."
  }
}

if (-not $Message) {
  $Message = "Update clinical drug guide app $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
}

Write-Step "Creating commit"
Get-GitOutput @("commit", "-m", $Message) | Write-Host

Write-Step "Pushing to GitHub"
Get-GitOutput @("push", "-u", "origin", "main") | Write-Host

Write-Host ""
Write-Host "Published to GitHub remote '$ExpectedRemoteUrl' on branch 'main'." -ForegroundColor Green
