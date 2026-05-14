$ErrorActionPreference = "Stop"

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$out = "database-backup-$stamp.sql.gz"

docker compose exec -T db pg_dump -U postgres clinical_drug_guide | gzip > $out

Write-Host "Wrote $out"
