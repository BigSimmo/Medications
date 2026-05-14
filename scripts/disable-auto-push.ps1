$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$hookPath = Join-Path $ProjectRoot ".git\hooks\post-commit"

if (Test-Path -LiteralPath $hookPath) {
  Remove-Item -LiteralPath $hookPath -Force
  Write-Host "Auto-push disabled." -ForegroundColor Green
} else {
  Write-Host "Auto-push was not enabled."
}
