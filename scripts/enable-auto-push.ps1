param(
  [string]$Remote = "origin",
  [string]$Branch = "main"
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

if (-not (Test-Path -LiteralPath ".git")) {
  throw "This folder is not a Git repository yet. Run scripts/publish-to-github.ps1 once first."
}

$remoteUrl = (git remote get-url $Remote 2>$null)
if ($LASTEXITCODE -ne 0 -or -not $remoteUrl) {
  throw "Git remote '$Remote' is not configured."
}

$hooksDir = Join-Path $ProjectRoot ".git\hooks"
New-Item -ItemType Directory -Path $hooksDir -Force | Out-Null

$hookPath = Join-Path $hooksDir "post-commit"
$hook = @"
#!/bin/sh
set -e

echo ""
echo "Auto-pushing commit to $Remote/$Branch..."
git push -u $Remote $Branch
"@

Set-Content -LiteralPath $hookPath -Value $hook -Encoding ASCII

Write-Host "Auto-push enabled." -ForegroundColor Green
Write-Host "After any successful local commit, Git will push to $Remote/$Branch."
