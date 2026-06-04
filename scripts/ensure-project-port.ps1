[CmdletBinding()]
param(
  [switch]$StopWrongLocalDevServer
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$ConfigPath = Join-Path $ProjectRoot ".project-boundary.json"
$AssertProject = Join-Path $ScriptDir "assert-project-boundary.ps1"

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

function Test-ExpectedAppIdentity {
  param($Config)
  $ProbeTimeoutSec = Get-EnvInt -Name "LOCAL_APP_HTTP_TIMEOUT_SEC" -Fallback 5

  try {
    $Health = Invoke-RestMethod -Uri (Add-CacheBuster $Config.expectedHealthUrl) -TimeoutSec $ProbeTimeoutSec
    if ($Health.status -ne $Config.expectedHealthStatus) { return $false }
    if ($Config.expectedHealthSource -and $Health.source -ne $Config.expectedHealthSource) { return $false }
    if ($Health.projectId -ne $Config.projectId) { return $false }

    $IdentityUrl = "http://$($Config.expectedDevHost):$($Config.expectedDevPort)/__app-identity.json"
    $Identity = Invoke-RestMethod -Uri (Add-CacheBuster $IdentityUrl) -TimeoutSec $ProbeTimeoutSec
    if ($Identity.projectId -ne $Config.projectId) { return $false }
    if ($Identity.packageName -ne $Config.packageName) { return $false }
    if ([int]$Identity.port -ne [int]$Config.expectedDevPort) { return $false }

    $Page = Invoke-WebRequest -Uri (Add-CacheBuster $Config.expectedLocalUrl) -UseBasicParsing -TimeoutSec $ProbeTimeoutSec
    $Content = [string]$Page.Content
    if (-not ($Content.Contains($Config.projectId) -and $Content.Contains($Config.displayName))) { return $false }

    $DrugsUrl = "http://$($Config.expectedDevHost):$($Config.expectedDevPort)/api/drugs"
    $Drugs = Invoke-RestMethod -Uri (Add-CacheBuster $DrugsUrl) -TimeoutSec $ProbeTimeoutSec
    if (@($Drugs).Count -ne [int]$Config.expectedDrugCount) { return $false }
    return $true
  } catch {
    return $false
  }
}

Push-Location $ProjectRoot
try {
  & $AssertProject
  $Config = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $ExpectedPort = [int]$Config.expectedDevPort

  $SharedGuard = Join-Path (Split-Path -Parent $ProjectRoot) ".local-dev\local-app-guard.mjs"
  if (Test-Path -LiteralPath $SharedGuard) {
    $Node = (Get-Command node.exe -ErrorAction Stop).Source
    & $Node $SharedGuard --project $Config.projectId --mode dev
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  $Listeners = @(Get-NetTCPConnection -LocalPort $ExpectedPort -State Listen -ErrorAction SilentlyContinue)
  if ($Listeners.Count -eq 0) {
    Write-Host "[project-port] OK: port $ExpectedPort is free."
    return
  }

  Write-Host "[project-port] Port $ExpectedPort is already in use. Inspecting listener identity:"
  $ProcessIds = @($Listeners | Select-Object -ExpandProperty OwningProcess -Unique)
  $Processes = @()
  foreach ($ProcessId in $ProcessIds) {
    $Proc = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction SilentlyContinue
    if ($Proc) {
      $Processes += $Proc
      Write-Host "[project-port] PID ${ProcessId}: $(Redact-CommandLine $Proc.CommandLine)"
    } else {
      Write-Host "[project-port] PID ${ProcessId}: process details unavailable"
    }
  }

  if (Test-ExpectedAppIdentity $Config) {
    Write-Host "[project-port] OK: existing listener is serving $($Config.projectId)."
    return
  }

  if (-not $StopWrongLocalDevServer) {
    throw "[project-port] Wrong app or unknown service is listening on port $ExpectedPort. To stop only a clearly local dev process, rerun: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\ensure-project-port.ps1 -StopWrongLocalDevServer"
  }

  $StoppedAny = $false
  foreach ($Proc in $Processes) {
    $CommandLine = [string]$Proc.CommandLine
    $ProcessName = [string]$Proc.Name
    $LooksLocalDev =
      $ProcessName -match '^(node|node\.exe|npm|npm\.cmd|pnpm|pnpm\.cmd|pwsh|pwsh\.exe|powershell|powershell\.exe)$' -or
      $CommandLine -match '(?i)(node|npm|pnpm|tsx|vite|next|playwright|serve-drug-guide|dev\.mjs|localhost|127\.0\.0\.1)'
    $LooksUnsafe = $CommandLine -match '(?i)(postgres|mysql|mariadb|mongodb|redis|docker|containerd|dockerd|sqlserver)'

    if ($LooksLocalDev -and -not $LooksUnsafe) {
      Write-Host "[project-port] Stopping wrong local dev listener PID $($Proc.ProcessId): $(Redact-CommandLine $CommandLine)"
      Stop-Process -Id $Proc.ProcessId -Force
      $StoppedAny = $true
    } else {
      Write-Host "[project-port] Refusing to stop PID $($Proc.ProcessId); process is not clearly a local dev server."
    }
  }

  Start-Sleep -Milliseconds 750
  $Remaining = @(Get-NetTCPConnection -LocalPort $ExpectedPort -State Listen -ErrorAction SilentlyContinue)
  if ($Remaining.Count -gt 0) {
    throw "[project-port] Port $ExpectedPort is still occupied after safe-stop attempt."
  }

  if ($StoppedAny) {
    Write-Host "[project-port] OK: wrong local dev listener was stopped and port $ExpectedPort is now free."
  } else {
    throw "[project-port] No listener was safe to stop."
  }
}
finally {
  Pop-Location
}
