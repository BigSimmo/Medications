param(
  [string]$Message = "",
  [switch]$SkipVerify
)

$ErrorActionPreference = "Stop"

$script = Join-Path $PSScriptRoot "publish-to-github.ps1"

if ($SkipVerify) {
  & $script -Message $Message -SkipVerify
} else {
  & $script -Message $Message
}
