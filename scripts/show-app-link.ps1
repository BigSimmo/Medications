[CmdletBinding()]
param(
  [string]$Slug = ""
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$BoundaryPath = Join-Path $ProjectRoot ".project-boundary.json"
$AssertLocalApp = Join-Path $ScriptDir "assert-local-app.ps1"

function Add-DrugHash {
  param(
    [string]$BaseUrl,
    [string]$DrugSlug
  )
  $CleanSlug = $DrugSlug.Trim().TrimStart("#")
  if ([string]::IsNullOrWhiteSpace($CleanSlug)) { return $BaseUrl }
  return "$BaseUrl#$CleanSlug"
}

Push-Location $ProjectRoot
try {
  if (-not (Test-Path -LiteralPath $BoundaryPath)) {
    throw "[app-link] Missing .project-boundary.json; cannot verify the local app URL."
  }
  if (-not (Test-Path -LiteralPath $AssertLocalApp)) {
    throw "[app-link] Missing assert-local-app.ps1; cannot verify the local app before returning a link."
  }

  & $AssertLocalApp

  $Config = Get-Content -LiteralPath $BoundaryPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $BaseUrl = [string]$Config.expectedLocalUrl
  $IdentityUrl = [string]$Config.expectedIdentityUrl
  $Link = Add-DrugHash -BaseUrl $BaseUrl -DrugSlug $Slug

  Write-Host "[app-link] Verified project: $($Config.displayName) ($($Config.projectId))"
  Write-Host "[app-link] Verified identity: $IdentityUrl"
  Write-Host "[app-link] Verified local address: $BaseUrl"
  Write-Host "[app-link] Link: $Link"
}
finally {
  Pop-Location
}
