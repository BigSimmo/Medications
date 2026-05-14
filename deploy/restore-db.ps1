param(
  [Parameter(Mandatory = $true)]
  [string]$DumpPath
)

$ErrorActionPreference = "Stop"

if (!(Test-Path -LiteralPath $DumpPath)) {
  throw "Dump not found: $DumpPath"
}

docker compose exec -T db psql -U postgres -d postgres -c "DROP DATABASE IF EXISTS clinical_drug_guide;"
docker compose exec -T db psql -U postgres -d postgres -c "CREATE DATABASE clinical_drug_guide;"

Get-Content -LiteralPath $DumpPath -AsByteStream | docker compose exec -T db sh -lc 'gzip -dc | psql -U postgres -d clinical_drug_guide'

Write-Host "Restored $DumpPath"
