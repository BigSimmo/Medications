param(
  [Parameter(Mandatory = $true)]
  [string]$DumpPath,
  [switch]$ConfirmRestore
)

$ErrorActionPreference = "Stop"

if (-not $ConfirmRestore) {
  throw "[restore-db] This command drops and recreates clinical_drug_guide. Rerun with -ConfirmRestore after verifying the dump path."
}

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$AssertProject = Join-Path $ProjectRoot "scripts\assert-project-boundary.ps1"
$DotEnvPath = Join-Path $ProjectRoot ".env"

function Test-DotEnvHasKey {
  param([Parameter(Mandatory = $true)][string]$Key)
  if (-not (Test-Path -LiteralPath $DotEnvPath)) { return $false }
  return [bool](Select-String -LiteralPath $DotEnvPath -Pattern "^\s*$([regex]::Escape($Key))\s*=" -Quiet)
}

function Prepare-ComposeEnvironment {
  if (-not $env:POSTGRES_PASSWORD -and -not (Test-DotEnvHasKey "POSTGRES_PASSWORD")) {
    throw "[restore-db] POSTGRES_PASSWORD is required in the environment or .env before Docker Compose can access the db service."
  }

  if (-not $env:ADMIN_API_KEY -and -not (Test-DotEnvHasKey "ADMIN_API_KEY")) {
    $env:ADMIN_API_KEY = "local-db-maintenance-placeholder"
  }
  if (-not $env:DOMAIN -and -not (Test-DotEnvHasKey "DOMAIN")) {
    $env:DOMAIN = "localhost"
  }
}

if (Test-Path -LiteralPath $AssertProject) {
  & $AssertProject
}

if (!(Test-Path -LiteralPath $DumpPath)) {
  throw "[restore-db] Dump not found: $DumpPath"
}

$ResolvedDump = (Resolve-Path -LiteralPath $DumpPath).Path
$Extension = [System.IO.Path]::GetExtension($ResolvedDump).ToLowerInvariant()
if ($Extension -notin @(".gz", ".sql")) {
  throw "[restore-db] Expected a .sql or .sql.gz dump file: $ResolvedDump"
}

Push-Location $ProjectRoot
try {
  Prepare-ComposeEnvironment
  Write-Host "[restore-db] Restoring $ResolvedDump into Docker Compose database clinical_drug_guide."
  Write-Host "[restore-db] Existing data in clinical_drug_guide will be dropped."

  docker compose exec -T db psql -U postgres -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'clinical_drug_guide' AND pid <> pg_backend_pid();"
  if ($LASTEXITCODE -ne 0) { throw "[restore-db] Failed to terminate existing database sessions." }

  docker compose exec -T db psql -U postgres -d postgres -c "DROP DATABASE IF EXISTS clinical_drug_guide;"
  if ($LASTEXITCODE -ne 0) { throw "[restore-db] Failed to drop clinical_drug_guide." }

  docker compose exec -T db psql -U postgres -d postgres -c "CREATE DATABASE clinical_drug_guide;"
  if ($LASTEXITCODE -ne 0) { throw "[restore-db] Failed to create clinical_drug_guide." }

  if ($ResolvedDump.ToLowerInvariant().EndsWith(".gz")) {
    Get-Content -LiteralPath $ResolvedDump -AsByteStream | docker compose exec -T db sh -lc 'gzip -dc | psql -U postgres -d clinical_drug_guide'
  } else {
    Get-Content -LiteralPath $ResolvedDump -AsByteStream | docker compose exec -T db psql -U postgres -d clinical_drug_guide
  }
  if ($LASTEXITCODE -ne 0) { throw "[restore-db] Restore pipeline failed." }

  Write-Host "[restore-db] Restored $ResolvedDump"
}
finally {
  Pop-Location
}
