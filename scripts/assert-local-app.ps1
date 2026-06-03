[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$ConfigPath = Join-Path $ProjectRoot ".project-boundary.json"
$AssertProject = Join-Path $ScriptDir "assert-project-boundary.ps1"
$LocalDir = Join-Path $ProjectRoot ".local"
$VerificationStampPath = Join-Path $LocalDir "local-app-verification.json"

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

function Redact-CommandLine {
  param([string]$CommandLine)
  if ([string]::IsNullOrWhiteSpace($CommandLine)) { return "" }
  $Redacted = $CommandLine -replace '(?i)(token|secret|password|passwd|pwd|api[_-]?key|connection[_-]?string)=("[^"]*"|\S+)', '$1=[REDACTED]'
  $Redacted = $Redacted -replace '(?i)(Bearer\s+)[A-Za-z0-9._~+/=-]+', '$1[REDACTED]'
  return $Redacted
}

function Add-CacheBuster {
  param([string]$Url)
  $Suffix = "identityCheck=$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())"
  if ($Url.Contains("?")) { return "$Url&$Suffix" }
  return "$Url`?$Suffix"
}

function Write-VerificationStamp {
  param($Config, [int]$ExpectedPort, [int]$DrugCount, [object[]]$ListenerPids)
  New-Item -ItemType Directory -Force -Path $LocalDir | Out-Null
  $Stamp = [ordered]@{
    projectId = [string]$Config.projectId
    packageName = [string]$Config.packageName
    displayName = [string]$Config.displayName
    port = $ExpectedPort
    expectedLocalUrl = [string]$Config.expectedLocalUrl
    expectedIdentityUrl = "http://$($Config.expectedDevHost):$ExpectedPort/__app-identity.json"
    drugCount = $DrugCount
    listenerPids = @($ListenerPids | ForEach-Object { [int]$_ })
    verifiedAt = [DateTimeOffset]::UtcNow.ToString("o")
  }
  $Stamp | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $VerificationStampPath -Encoding UTF8
}

Push-Location $ProjectRoot
try {
  & $AssertProject
  $Config = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $ExpectedPort = [int]$Config.expectedDevPort
  $ProbeTimeoutSec = Get-EnvInt -Name "LOCAL_APP_HTTP_TIMEOUT_SEC" -Fallback 5

  $Listeners = @(Get-NetTCPConnection -LocalPort $ExpectedPort -State Listen -ErrorAction SilentlyContinue)
  if ($Listeners.Count -eq 0) {
    throw "[local-app] No listener found on expected port $ExpectedPort. Start this project with: npm run dev:safe"
  }

  $ListenerPids = @($Listeners | Select-Object -ExpandProperty OwningProcess -Unique)
  foreach ($ProcessId in $ListenerPids) {
    $Proc = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction SilentlyContinue
    if ($Proc) {
      Write-Host "[local-app] Port $ExpectedPort listener PID ${ProcessId}: $(Redact-CommandLine $Proc.CommandLine)"
    } else {
      Write-Host "[local-app] Port $ExpectedPort listener PID ${ProcessId}: process details unavailable"
    }
  }

  try {
    $Health = Invoke-RestMethod -Uri (Add-CacheBuster $Config.expectedHealthUrl) -TimeoutSec $ProbeTimeoutSec
  } catch {
    throw "[local-app] Expected health endpoint is not reachable at $($Config.expectedHealthUrl). Start the app from $($Config.expectedRoot)."
  }

  if ($Health.status -ne $Config.expectedHealthStatus) {
    throw "[local-app] Health endpoint status '$($Health.status)' does not match expected '$($Config.expectedHealthStatus)'."
  }
  if ($Health.source -ne $Config.expectedHealthSource) {
    throw "[local-app] Health endpoint source '$($Health.source)' does not match expected '$($Config.expectedHealthSource)'."
  }
  if ($Health.projectId -ne $Config.projectId) {
    throw "[local-app] Health endpoint projectId '$($Health.projectId)' does not match expected '$($Config.projectId)'."
  }

  $IdentityUrl = "http://$($Config.expectedDevHost):$ExpectedPort/__app-identity.json"
  try {
    $Identity = Invoke-RestMethod -Uri (Add-CacheBuster $IdentityUrl) -TimeoutSec $ProbeTimeoutSec
  } catch {
    throw "[local-app] Expected app identity endpoint is not reachable at $IdentityUrl."
  }
  if ($Identity.projectId -ne $Config.projectId) {
    throw "[local-app] Identity endpoint projectId '$($Identity.projectId)' does not match expected '$($Config.projectId)'."
  }
  if ($Identity.packageName -ne $Config.packageName) {
    throw "[local-app] Identity endpoint packageName '$($Identity.packageName)' does not match expected '$($Config.packageName)'."
  }
  if ([int]$Identity.port -ne $ExpectedPort) {
    throw "[local-app] Identity endpoint port '$($Identity.port)' does not match expected '$ExpectedPort'."
  }

  try {
    $Page = Invoke-WebRequest -Uri (Add-CacheBuster $Config.expectedLocalUrl) -UseBasicParsing -TimeoutSec $ProbeTimeoutSec
  } catch {
    throw "[local-app] Expected app shell is not reachable at $($Config.expectedLocalUrl)."
  }

  $Content = [string]$Page.Content
  if (-not $Content.Contains($Config.projectId)) {
    throw "[local-app] App shell at $($Config.expectedLocalUrl) does not contain project marker '$($Config.projectId)'."
  }
  if (-not $Content.Contains($Config.displayName)) {
    throw "[local-app] App shell at $($Config.expectedLocalUrl) does not contain display name '$($Config.displayName)'."
  }

  $DrugsUrl = "http://$($Config.expectedDevHost):$ExpectedPort/api/drugs"
  try {
    $Drugs = Invoke-RestMethod -Uri (Add-CacheBuster $DrugsUrl) -TimeoutSec $ProbeTimeoutSec
  } catch {
    throw "[local-app] Expected drugs endpoint is not reachable at $DrugsUrl."
  }

  $DrugCount = @($Drugs).Count
  if ($DrugCount -ne [int]$Config.expectedDrugCount) {
    throw "[local-app] Drug count '$DrugCount' does not match expected '$($Config.expectedDrugCount)'."
  }

  Write-VerificationStamp -Config $Config -ExpectedPort $ExpectedPort -DrugCount $DrugCount -ListenerPids $ListenerPids
  Write-Host "[local-app] OK: $($Config.displayName) ($($Config.projectId)) is running at $($Config.expectedLocalUrl) with $DrugCount drugs."
}
finally {
  Pop-Location
}
