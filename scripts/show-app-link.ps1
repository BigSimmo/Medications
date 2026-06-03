[CmdletBinding()]
param(
  [string]$Slug = "",
  [switch]$TrustRecentVerification
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$BoundaryPath = Join-Path $ProjectRoot ".project-boundary.json"
$AssertLocalApp = Join-Path $ScriptDir "assert-local-app.ps1"
$VerificationStampPath = Join-Path $ProjectRoot ".local\local-app-verification.json"

function Add-DrugHash {
  param(
    [string]$BaseUrl,
    [string]$DrugSlug
  )
  $CleanSlug = $DrugSlug.Trim().TrimStart("#")
  if ([string]::IsNullOrWhiteSpace($CleanSlug)) { return $BaseUrl }
  return "$BaseUrl#$CleanSlug"
}

function Get-EnvInt {
  param(
    [string]$Name,
    [int]$Fallback
  )
  $Raw = [Environment]::GetEnvironmentVariable($Name)
  if ([string]::IsNullOrWhiteSpace($Raw)) { return $Fallback }
  $Parsed = 0
  if ([int]::TryParse($Raw, [ref]$Parsed) -and $Parsed -gt 0) { return $Parsed }
  return $Fallback
}

function Test-RecentVerificationStamp {
  param($Config)
  if (-not (Test-Path -LiteralPath $VerificationStampPath)) { return $false }
  try {
    $Stamp = Get-Content -LiteralPath $VerificationStampPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($Stamp.projectId -ne $Config.projectId) { return $false }
    if ($Stamp.packageName -ne $Config.packageName) { return $false }
    if ([int]$Stamp.port -ne [int]$Config.expectedDevPort) { return $false }
    if ([string]$Stamp.expectedLocalUrl -ne [string]$Config.expectedLocalUrl) { return $false }
    $VerifiedAt = [DateTimeOffset]::Parse([string]$Stamp.verifiedAt)
    $MaxAgeSec = Get-EnvInt -Name "LOCAL_APP_VERIFICATION_STAMP_MAX_AGE_SEC" -Fallback 300
    return ([DateTimeOffset]::UtcNow - $VerifiedAt).TotalSeconds -le $MaxAgeSec
  } catch {
    return $false
  }
}

Push-Location $ProjectRoot
try {
  if (-not (Test-Path -LiteralPath $BoundaryPath)) {
    throw "[app-link] Missing .project-boundary.json; cannot verify the local app URL."
  }
  if (-not (Test-Path -LiteralPath $AssertLocalApp)) {
    throw "[app-link] Missing assert-local-app.ps1; cannot verify the local app before returning a link."
  }

  $Config = Get-Content -LiteralPath $BoundaryPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if (-not ($TrustRecentVerification -and (Test-RecentVerificationStamp -Config $Config))) {
    & $AssertLocalApp
  } else {
    Write-Host "[app-link] Using recent local app verification stamp."
  }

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
