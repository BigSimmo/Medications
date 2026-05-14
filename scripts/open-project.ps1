[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$AssertProject = Join-Path $ScriptDir "assert-project-boundary.ps1"

Set-Location -LiteralPath $ProjectRoot
& $AssertProject

$Code = Get-Command code -ErrorAction SilentlyContinue
if ($Code) {
  & $Code.Source $ProjectRoot
  Write-Host "[open-project] Opened $ProjectRoot in VS Code."
} else {
  Write-Host "[open-project] VS Code CLI 'code' was not found. Project root: $ProjectRoot"
}
