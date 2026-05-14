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

function Escape-SingleQuotedPowerShell {
  param([string]$Value)
  return $Value.Replace("'", "''")
}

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
  $OutLog = Join-Path $TmpDir "local-dev-8081.out.log"
  $ErrLog = Join-Path $TmpDir "local-dev-8081.err.log"
  Set-Content -LiteralPath $OutLog -Value "" -Encoding UTF8
  Set-Content -LiteralPath $ErrLog -Value "" -Encoding UTF8

  $ChildCommand = @"
`$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath '$(Escape-SingleQuotedPowerShell $ProjectRoot)'
`$env:PORT = '$ExpectedPort'
`$env:FIXTURE_MODE = '1'
`$env:API_UPSTREAM = ''
& '$(Escape-SingleQuotedPowerShell $Node)' '$(Escape-SingleQuotedPowerShell $ServerScript)' 1>> '$(Escape-SingleQuotedPowerShell $OutLog)' 2>> '$(Escape-SingleQuotedPowerShell $ErrLog)'
"@
  $EncodedCommand = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($ChildCommand))
  $Launcher = (Get-Command powershell.exe -ErrorAction Stop).Source
  $CommandLine = "`"$Launcher`" -NoProfile -ExecutionPolicy Bypass -EncodedCommand $EncodedCommand"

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
      $env:PORT = [string]$ExpectedPort
      $env:FIXTURE_MODE = "1"
      $env:API_UPSTREAM = ""
      $Proc = Start-Process -FilePath $Node -ArgumentList @($ServerScript) -WorkingDirectory $ProjectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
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
