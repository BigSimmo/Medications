[CmdletBinding()]
param(
  [switch]$StopWrongLocalDevServer
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$ConfigPath = Join-Path $ProjectRoot ".project-boundary.json"
$AssertProject = Join-Path $ScriptDir "assert-project-boundary.ps1"
$EnsurePort = Join-Path $ScriptDir "ensure-project-port.ps1"
$AssertLocalApp = Join-Path $ScriptDir "assert-local-app.ps1"

Push-Location $ProjectRoot
try {
  & $AssertProject
  $Config = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $ExpectedPort = [int]$Config.expectedDevPort

  if ($StopWrongLocalDevServer) {
    & $EnsurePort -StopWrongLocalDevServer
  } else {
    & $EnsurePort
  }

  $Listeners = @(Get-NetTCPConnection -LocalPort $ExpectedPort -State Listen -ErrorAction SilentlyContinue)
  if ($Listeners.Count -gt 0) {
    & $AssertLocalApp
    return
  }

  $Node = (Get-Command node -ErrorAction Stop).Source
  $ServerScript = Join-Path $ProjectRoot "artifacts\api-server\tests\serve-drug-guide.mjs"
  $TmpDir = Join-Path $ProjectRoot "tmp"
  New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null
  $LogPrefix = "local-dev-$($Config.projectId)-$ExpectedPort"
  $OutLog = Join-Path $TmpDir "$LogPrefix.out.log"
  $ErrLog = Join-Path $TmpDir "$LogPrefix.err.log"
  Set-Content -LiteralPath $OutLog -Value "" -Encoding UTF8
  Set-Content -LiteralPath $ErrLog -Value "" -Encoding UTF8

  $ComSpec = $env:ComSpec
  if ([string]::IsNullOrWhiteSpace($ComSpec)) {
    $ComSpec = (Get-Command cmd.exe -ErrorAction Stop).Source
  }
  $CommandLine = "`"$ComSpec`" /d /s /c `"`"$Node`" `"$ServerScript`" --port $ExpectedPort --fixture 1>> `"$OutLog`" 2>> `"$ErrLog`"`""

  try {
    $Startup = ([WmiClass]"Win32_ProcessStartup").CreateInstance()
    $Startup.ShowWindow = 0
    $Result = ([WmiClass]"Win32_Process").Create($CommandLine, $ProjectRoot, $Startup)
    if ($Result.ReturnValue -ne 0) {
      throw "Win32_Process.Create returned $($Result.ReturnValue)"
    }
    $StartedPid = $Result.ProcessId
  }
  catch {
    Write-Host "[dev-safe] WMI launch failed; falling back to Start-Process. $($_.Exception.Message)"
    $OldPort = $env:PORT
    $OldFixtureMode = $env:FIXTURE_MODE
    $OldApiUpstream = $env:API_UPSTREAM
    try {
      $env:PORT = $null
      $env:FIXTURE_MODE = $null
      $env:API_UPSTREAM = $null
      $Proc = Start-Process -FilePath $Node -ArgumentList @($ServerScript, "--port", [string]$ExpectedPort, "--fixture") -WorkingDirectory $ProjectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
      $StartedPid = $Proc.Id
    }
    finally {
      $env:PORT = $OldPort
      $env:FIXTURE_MODE = $OldFixtureMode
      $env:API_UPSTREAM = $OldApiUpstream
    }
  }

  Write-Host "[dev-safe] Started $($Config.projectId) fixture server on $($Config.expectedLocalUrl) (launcher PID $StartedPid)."

  $Deadline = (Get-Date).AddSeconds(20)
  do {
    Start-Sleep -Milliseconds 750
    try {
      & $AssertLocalApp
      Write-Host "[dev-safe] Logs: $OutLog"
      return
    } catch {
      if ((Get-Date) -gt $Deadline) {
        throw "[dev-safe] Server started but identity verification did not pass within 20 seconds. Check $ErrLog"
      }
    }
  } while ($true)
}
finally {
  Pop-Location
}
