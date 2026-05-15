param()

$ErrorActionPreference = "Stop"

$bytes = [byte[]]::new(32)
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try {
  $rng.GetBytes($bytes)
} finally {
  $rng.Dispose()
}
$key = -join ($bytes | ForEach-Object { $_.ToString("x2") })

Write-Host "ADMIN_API_KEY=$key"
Write-Host ""
Write-Host "Use this value only as a secret:"
Write-Host "- Local Docker/self-hosting: paste it into .env as ADMIN_API_KEY"
Write-Host "- Railway: add it to the app/API service Variables as ADMIN_API_KEY"
Write-Host ""
Write-Host "Do not commit this key to source control, docs, screenshots, or chat logs."
