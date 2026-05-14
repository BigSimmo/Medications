param(
  [string]$Message = "",
  [string]$RemoteUrl = "https://github.com/BigSimmo/medication-app-clean.git",
  [string]$Branch = "main",
  [switch]$SkipVerify,
  [switch]$AllowDatabaseFiles
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$Text) {
  Write-Host ""
  Write-Host "==> $Text" -ForegroundColor Cyan
}

function Require-Command([string]$Name) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Required command '$Name' was not found on PATH."
  }
}

function Invoke-Pnpm([string[]]$Args) {
  if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
    if (Get-Command corepack -ErrorAction SilentlyContinue) {
      corepack enable | Out-Null
    }
  }
  if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
    throw "pnpm was not found. Install Node.js with Corepack enabled, then run: corepack enable"
  }
  & pnpm @Args
  if ($LASTEXITCODE -ne 0) {
    throw "pnpm $($Args -join ' ') failed with exit code $LASTEXITCODE."
  }
}

function Get-RepoRoot {
  try {
    return (git rev-parse --show-toplevel 2>$null).Trim()
  } catch {
    return $null
  }
}

$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

Require-Command git

if (-not (Test-Path -LiteralPath ".git")) {
  Write-Step "Initialising Git repository"
  git init
}

$RepoRoot = Get-RepoRoot
if (-not $RepoRoot) {
  throw "Could not determine Git repository root."
}
Set-Location $RepoRoot

Write-Step "Using repository root: $RepoRoot"

$currentBranch = (git branch --show-current).Trim()
if (-not $currentBranch) {
  git checkout -B $Branch
} elseif ($currentBranch -ne $Branch) {
  git branch -M $Branch
}

$hasOrigin = $false
try {
  $null = git remote get-url origin 2>$null
  $hasOrigin = $LASTEXITCODE -eq 0
} catch {
  $hasOrigin = $false
}

if ($hasOrigin) {
  $existingRemote = (git remote get-url origin).Trim()
  if ($existingRemote -ne $RemoteUrl) {
    Write-Step "Updating GitHub remote"
    git remote set-url origin $RemoteUrl
  }
} else {
  Write-Step "Adding GitHub remote"
  git remote add origin $RemoteUrl
}

if (-not $SkipVerify) {
  Write-Step "Running full verification before publish"
  Invoke-Pnpm @("run", "verify")
} else {
  Write-Step "Skipping verification because -SkipVerify was supplied"
}

Write-Step "Staging changes"
git add -A

$stagedFiles = @(git diff --cached --name-only)
if ($stagedFiles.Count -eq 0) {
  Write-Host "No changes to publish."
  exit 0
}

$blockedPatterns = @(
  '(^|/)\.env($|\.)',
  '\.sql$',
  '\.sql\.gz$',
  '\.dump$',
  '\.backup$',
  'database-dump\.sql\.gz$'
)

  if (-not $AllowDatabaseFiles) {
    $blocked = @()
    foreach ($file in $stagedFiles) {
      $normalised = $file -replace '\\', '/'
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
    git reset -- $blocked | Out-Null
    throw "Refusing to commit database/secret-like files: $($blocked -join ', '). Keep database imports separate from GitHub, or rerun with -AllowDatabaseFiles if this is intentional."
  }
}

if (-not $Message) {
  $Message = "Update clinical drug guide app $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
}

Write-Step "Creating commit"
git commit -m $Message

Write-Step "Pushing to GitHub"
git push -u origin $Branch

Write-Host ""
Write-Host "Published to GitHub remote '$RemoteUrl' on branch '$Branch'." -ForegroundColor Green
