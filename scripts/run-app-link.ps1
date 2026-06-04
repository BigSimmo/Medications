[CmdletBinding()]
param(
  [string]$Slug = ""
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$StartProjectDev = Join-Path $ScriptDir "start-project-dev.ps1"
$ShowAppLink = Join-Path $ScriptDir "show-app-link.ps1"

Push-Location $ProjectRoot
try {
  & $StartProjectDev

  if ([string]::IsNullOrWhiteSpace($Slug)) {
    & $ShowAppLink -TrustRecentVerification
  } else {
    & $ShowAppLink -Slug $Slug -TrustRecentVerification
  }
}
finally {
  Pop-Location
}
