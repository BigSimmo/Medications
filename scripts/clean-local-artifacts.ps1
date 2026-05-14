[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$AssertProject = Join-Path $ScriptDir "assert-project-boundary.ps1"

function Normalize-PathValue {
  param([Parameter(Mandatory = $true)][string]$Value)
  return ([System.IO.Path]::GetFullPath($Value)).TrimEnd([char[]]@("\", "/"))
}

function Remove-PathUnderProject {
  param([Parameter(Mandatory = $true)][string]$Path)
  $Root = Normalize-PathValue $ProjectRoot
  $Full = Normalize-PathValue $Path
  if ($Full -ne $Root -and -not $Full.StartsWith("$Root\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "[clean-local-artifacts] Refusing to remove path outside project root: $Full"
  }
  if (Test-Path -LiteralPath $Full) {
    Remove-Item -LiteralPath $Full -Recurse -Force
    Write-Host "[clean-local-artifacts] Removed $Full"
  }
}

Push-Location $ProjectRoot
try {
  & $AssertProject

  foreach ($Base in @($ProjectRoot, (Join-Path $ProjectRoot "artifacts\api-server"))) {
    if (-not (Test-Path -LiteralPath $Base)) { continue }
    Get-ChildItem -LiteralPath $Base -Force -Directory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -eq "test-results" -or $_.Name -like "playwright-report*" } |
      ForEach-Object { Remove-PathUnderProject $_.FullName }
  }

  foreach ($Relative in @(
    "coverage",
    "reports\appraiser-coverage.json",
    "reports\appraiser-coverage.md",
    "reports\badge-audit.json",
    "reports\badge-audit.md",
    "reports\full-drug-content-review.json",
    "reports\full-drug-content-review.md",
    "reports\patient-context-review.json",
    "reports\patient-context-review.md",
    "reports\proposed-drug-snapshot-edits.json",
    "reports\source-cache-manifest.json",
    "reports\source-review-apply.json",
    "reports\unresolved-source-gaps.md"
  )) {
    Remove-PathUnderProject (Join-Path $ProjectRoot $Relative)
  }

  Write-Host "[clean-local-artifacts] OK: generated local proof/report artifacts were removed if present."
}
finally {
  Pop-Location
}
