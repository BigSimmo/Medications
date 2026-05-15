param(
  [string]$OutputDirectory = "data\backups"
)

$ErrorActionPreference = "Stop"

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
    throw "[backup-db] POSTGRES_PASSWORD is required in the environment or .env before Docker Compose can access the db service."
  }

  if (-not $env:ADMIN_API_KEY -and -not (Test-DotEnvHasKey "ADMIN_API_KEY")) {
    $env:ADMIN_API_KEY = "local-db-maintenance-placeholder"
  }
  if (-not $env:DOMAIN -and -not (Test-DotEnvHasKey "DOMAIN")) {
    $env:DOMAIN = "localhost"
  }
}

function Normalize-PathValue {
  param([Parameter(Mandatory = $true)][string]$Value)
  return ([System.IO.Path]::GetFullPath($Value)).TrimEnd([char[]]@("\", "/"))
}

function Resolve-PathUnderProject {
  param([Parameter(Mandatory = $true)][string]$PathValue)
  $Root = Normalize-PathValue $ProjectRoot
  $Candidate = if ([System.IO.Path]::IsPathRooted($PathValue)) {
    $PathValue
  } else {
    Join-Path $ProjectRoot $PathValue
  }
  $Full = Normalize-PathValue $Candidate
  if ($Full -ne $Root -and -not $Full.StartsWith("$Root\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "[backup-db] Refusing to write outside project root: $Full"
  }
  return $Full
}

if (Test-Path -LiteralPath $AssertProject) {
  & $AssertProject
}

$BackupDir = Resolve-PathUnderProject $OutputDirectory
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$out = Join-Path $BackupDir "database-backup-$stamp.sql.gz"

Push-Location $ProjectRoot
try {
  Prepare-ComposeEnvironment
  Write-Host "[backup-db] Writing Docker Compose database backup to $out"
  docker compose exec -T db sh -lc "pg_dump -U postgres clinical_drug_guide | gzip -c" > $out
  if ($LASTEXITCODE -ne 0) {
    throw "[backup-db] docker compose backup command failed with exit code $LASTEXITCODE."
  }
  if (-not (Test-Path -LiteralPath $out) -or (Get-Item -LiteralPath $out).Length -eq 0) {
    throw "[backup-db] Backup file was not created or is empty: $out"
  }
  Write-Host "[backup-db] Wrote $out"
}
finally {
  if ((Test-Path -LiteralPath $out) -and (Get-Item -LiteralPath $out).Length -eq 0) {
    Remove-Item -LiteralPath $out -Force
    Write-Host "[backup-db] Removed empty failed backup file: $out"
  }
  Pop-Location
}
