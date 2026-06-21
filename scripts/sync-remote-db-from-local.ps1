param(
  [switch]$Write,
  [switch]$AllowRemote,
  [switch]$AllowInsecureTls,
  [switch]$SkipSchemaMigration
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$Text) {
  Write-Host ""
  Write-Host "==> $Text" -ForegroundColor Cyan
}

function Get-ProjectRoot {
  return Split-Path -Parent $PSScriptRoot
}

function Resolve-Node {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if ($node) {
    return $node.Source
  }

  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "OpenAI\Codex\bin\node.exe"),
    (Join-Path $HOME ".cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe")
  )

  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate) {
      return $candidate
    }
  }

  throw "Node.js was not found. Install Node.js, or run this from Codex where the bundled Node runtime is available."
}

function Require-DatabaseUrl {
  if (-not $env:DATABASE_URL -or -not $env:DATABASE_URL.Trim()) {
    throw "DATABASE_URL is not set. Set it in this PowerShell session before running this script."
  }
}

function Get-DatabaseHost {
  try {
    return ([System.Uri]$env:DATABASE_URL.Trim()).Host.ToLowerInvariant().Trim("[", "]")
  } catch {
    throw "DATABASE_URL must be a valid connection URL."
  }
}

function Assert-DatabaseUrlAllowed {
  $hostName = Get-DatabaseHost
  $localHosts = @("localhost", "127.0.0.1", "::1", "host.docker.internal", "db")
  if ($AllowRemote -or $localHosts -contains $hostName) {
    return
  }

  throw "Refusing to touch non-local database `"$hostName`". Use a local DATABASE_URL, or pass -AllowRemote only after explicit approval."
}

$ProjectRoot = Get-ProjectRoot
Set-Location $ProjectRoot

$AssertProject = Join-Path $ProjectRoot "scripts\assert-project-boundary.ps1"
if (Test-Path -LiteralPath $AssertProject) {
  & $AssertProject
}

Require-DatabaseUrl
Assert-DatabaseUrlAllowed

$Node = Resolve-Node
$Tsx = Join-Path $ProjectRoot "scripts\node_modules\tsx\dist\cli.mjs"
$SchemaScript = Join-Path $ProjectRoot "scripts\src\ensure-db-schema.ts"
$SyncScript = Join-Path $ProjectRoot "scripts\src\sync-local-db-from-snapshot.ts"

if (-not (Test-Path -LiteralPath $Tsx)) {
  throw "tsx was not found at $Tsx. Restore dependencies before syncing."
}

if ($AllowInsecureTls) {
  $env:NODE_TLS_REJECT_UNAUTHORIZED = "0"
  Write-Step "Using insecure TLS override for this process"
  Write-Host "This is intended only for one-off Railway public proxy syncs when certificate verification fails." -ForegroundColor Yellow
}

if (-not $SkipSchemaMigration) {
  Write-Step "Ensuring remote schema supports patient row metadata"
  & $Node $Tsx $SchemaScript
  if ($LASTEXITCODE -ne 0) {
    throw "Schema migration failed."
  }
}

$syncArgs = @($Tsx, $SyncScript)
if ($Write) {
  $syncArgs += "--write"
}
if ($AllowRemote) {
  $syncArgs += "--allow-remote"
}

Write-Step ($(if ($Write) { "Writing local snapshot to database" } else { "Checking database against local snapshot" }))
& $Node @syncArgs
if ($LASTEXITCODE -ne 0) {
  throw "Snapshot sync failed."
}

if ($Write) {
  Write-Step "Verifying database after write"
  $verifyArgs = @($Tsx, $SyncScript)
  if ($AllowRemote) {
    $verifyArgs += "--allow-remote"
  }
  & $Node @verifyArgs
  if ($LASTEXITCODE -ne 0) {
    throw "Post-write verification failed."
  }
}

Write-Host ""
Write-Host "Database sync command completed." -ForegroundColor Green
