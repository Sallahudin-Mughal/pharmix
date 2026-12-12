#Requires -Version 5.1
<#
.SYNOPSIS
  Runs a private PostgreSQL cluster for Pharmix without touching any existing
  PostgreSQL instance on the machine.

.DESCRIPTION
  Creates a separate data directory (`.pgdata/`) and listens on port 5433
  (configurable). Inside that cluster it creates the two roles from D10:

    pharmix_admin  superuser, only used during setup (password never stored)
    pharma_owner   owns the schema, runs migrations
    pharma_app     runtime role, NOBYPASSRLS (row-level security actually applies)

  Because the cluster is separate, nothing is added to the PostgreSQL service
  on port 5432 and no other project's roles, databases or passwords change.
  Delete `.pgdata/` to remove the whole cluster.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/local-db.ps1 bootstrap

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/local-db.ps1 reset -Force
#>
param(
  [ValidateSet("bootstrap", "init", "start", "stop", "status", "reset")]
  [string]$Action = "bootstrap",
  [int]$Port = 5433,
  [string]$DataDir,
  [string]$PgBin = "C:\Program Files\PostgreSQL\17\bin",
  [switch]$Force
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not $DataDir) { $DataDir = Join-Path $RepoRoot ".pgdata" }
$DataDir = [IO.Path]::GetFullPath($DataDir)
$EnvFile = Join-Path $RepoRoot ".env"
$LogFile = Join-Path $DataDir "server.log"

$InitDb = Join-Path $PgBin "initdb.exe"
$PgCtl = Join-Path $PgBin "pg_ctl.exe"
$PgIsReady = Join-Path $PgBin "pg_isready.exe"
$Psql = Join-Path $PgBin "psql.exe"

$AdminUser = "pharmix_admin"
$OwnerUser = "pharma_owner"
$AppUser = "pharma_app"
$Database = "pharmix"

foreach ($exe in @($InitDb, $PgCtl, $Psql)) {
  if (-not (Test-Path $exe)) {
    throw "PostgreSQL binary not found: $exe. Pass -PgBin 'C:\path\to\pg\bin'."
  }
}

function New-Secret([int]$Bytes = 24) {
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $buffer = New-Object byte[] $Bytes
    $rng.GetBytes($buffer)
    return ($buffer | ForEach-Object { $_.ToString("x2") }) -join ""
  }
  finally {
    $rng.Dispose()
  }
}

function Set-EnvValue([string]$Key, [string]$Value) {
  if (-not (Test-Path $EnvFile)) {
    Copy-Item (Join-Path $RepoRoot ".env.example") $EnvFile
  }

  $lines = [IO.File]::ReadAllLines($EnvFile)
  $pattern = "^\s*" + [regex]::Escape($Key) + "="
  $found = $false
  $output = foreach ($line in $lines) {
    if ($line -match $pattern) {
      $found = $true
      "$Key=`"$Value`""
    }
    else {
      $line
    }
  }
  if (-not $found) { $output = @($output) + "$Key=`"$Value`"" }

  $encoding = New-Object System.Text.UTF8Encoding($false)
  [IO.File]::WriteAllLines($EnvFile, [string[]]$output, $encoding)
}

function Test-ServerRunning {
  if (-not (Test-Path (Join-Path $DataDir "PG_VERSION"))) { return $false }
  & $PgCtl -D $DataDir status *> $null
  return ($LASTEXITCODE -eq 0)
}

function Assert-PortFree {
  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if ($listener) {
    throw "Port $Port is already in use (PID $($listener.OwningProcess)). Stop that service or pass a different -Port."
  }
}

function Start-Server {
  if (Test-ServerRunning) {
    Write-Host "PostgreSQL already running on port $Port." -ForegroundColor DarkGray
    return
  }
  Assert-PortFree

  Write-Host "Starting PostgreSQL on port $Port..." -ForegroundColor Cyan

  # Launch postgres directly and detached. `pg_ctl start` ties the server to the
  # calling shell's process tree, so it dies when the command that started it
  # exits (which happens in this repo's scripted workflow).
  $stdoutLog = Join-Path $DataDir "server.out.log"
  $postgres = Start-Process -FilePath (Join-Path $PgBin "postgres.exe") `
    -ArgumentList @("-D", "`"$DataDir`"", "-p", "$Port") `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $LogFile `
    -WindowStyle Hidden -PassThru

  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    & $PgIsReady -h localhost -p $Port -q *> $null
    if ($LASTEXITCODE -eq 0) { return }
    if ($postgres.HasExited) {
      throw "PostgreSQL exited during startup (code $($postgres.ExitCode)). See $LogFile."
    }
    Start-Sleep -Milliseconds 250
  }

  throw "PostgreSQL did not become ready on port $Port within 15s. See $LogFile."
}

function Stop-Server {
  if (-not (Test-ServerRunning)) {
    Write-Host "PostgreSQL is not running." -ForegroundColor DarkGray
    return
  }
  Write-Host "Stopping PostgreSQL..." -ForegroundColor Cyan
  & $PgCtl -D $DataDir -m fast -w stop
  if ($LASTEXITCODE -ne 0) { throw "pg_ctl stop failed (exit $LASTEXITCODE)." }
}

function Invoke-Psql([string]$User, [string]$Password, [string]$Db, [string]$Sql) {
  $env:PGPASSWORD = $Password
  try {
    & $Psql -U $User -h localhost -p $Port -d $Db -v ON_ERROR_STOP=1 -c $Sql
    if ($LASTEXITCODE -ne 0) { throw "psql failed (exit $LASTEXITCODE)." }
  }
  finally {
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
  }
}

function Initialize-Cluster {
  if (Test-Path (Join-Path $DataDir "PG_VERSION")) {
    throw "Cluster already exists at $DataDir. Use 'bootstrap' to start it, or 'reset -Force' to recreate."
  }
  if ((Test-Path $DataDir) -and (Get-ChildItem $DataDir -Force | Select-Object -First 1)) {
    throw "$DataDir is not empty but is not a PostgreSQL cluster. Move it away, then retry."
  }

  if (-not (Test-Path $DataDir)) {
    New-Item -ItemType Directory -Path $DataDir | Out-Null
  }

  $adminPassword = New-Secret
  $ownerPassword = New-Secret
  $appPassword = New-Secret

  $pwFile = [IO.Path]::GetTempFileName()
  try {
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [IO.File]::WriteAllText($pwFile, $adminPassword, $utf8)

    Write-Host "Creating cluster in $DataDir (this takes a few seconds)..." -ForegroundColor Cyan
    & $InitDb -D $DataDir -U $AdminUser --pwfile=$pwFile `
      --auth-host=scram-sha-256 --encoding=UTF8 --locale=C
    if ($LASTEXITCODE -ne 0) { throw "initdb failed (exit $LASTEXITCODE)." }
  }
  finally {
    Remove-Item $pwFile -Force -ErrorAction SilentlyContinue
  }

  Start-Server

  Write-Host "Creating roles and database..." -ForegroundColor Cyan
  Invoke-Psql $AdminUser $adminPassword "postgres" `
    "CREATE ROLE $OwnerUser LOGIN PASSWORD '$ownerPassword' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS"
  Invoke-Psql $AdminUser $adminPassword "postgres" `
    "CREATE ROLE $AppUser LOGIN PASSWORD '$appPassword' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS"
  Invoke-Psql $AdminUser $adminPassword "postgres" `
    "CREATE DATABASE $Database OWNER $OwnerUser"

  $grants = @"
REVOKE ALL ON DATABASE $Database FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE $Database TO $OwnerUser;
GRANT CONNECT ON DATABASE $Database TO $AppUser;
ALTER SCHEMA public OWNER TO $OwnerUser;
GRANT USAGE, CREATE ON SCHEMA public TO $OwnerUser;
GRANT USAGE ON SCHEMA public TO $AppUser;
ALTER DEFAULT PRIVILEGES FOR ROLE $OwnerUser IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO $AppUser;
ALTER DEFAULT PRIVILEGES FOR ROLE $OwnerUser IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO $AppUser;
"@
  Invoke-Psql $AdminUser $adminPassword $Database $grants

  # Build with -f: `?schema=` inside a double-quoted string is parsed as part
  # of the variable name and silently corrupts the URL.
  $ownerUrl = "postgresql://{0}:{1}@localhost:{2}/{3}?schema=public" -f $OwnerUser, $ownerPassword, $Port, $Database
  $appUrl = "postgresql://{0}:{1}@localhost:{2}/{3}?schema=public" -f $AppUser, $appPassword, $Port, $Database
  Set-EnvValue "DATABASE_URL" $appUrl
  Set-EnvValue "MIGRATION_DATABASE_URL" $ownerUrl

  Write-Host ""
  Write-Host "Cluster ready at $DataDir (port $Port)." -ForegroundColor Green
  Write-Host "Roles: $OwnerUser (migrations) + $AppUser (runtime, NOBYPASSRLS)." -ForegroundColor Green
  Write-Host "Credentials were written to .env (gitignored) and not printed." -ForegroundColor Green
}

function Invoke-Bootstrap {
  if (-not (Test-Path (Join-Path $DataDir "PG_VERSION"))) {
    Initialize-Cluster
  }
  Start-Server

  Push-Location $RepoRoot
  try {
    Write-Host "Applying migrations as $OwnerUser..." -ForegroundColor Cyan
    & pnpm db:deploy
    if ($LASTEXITCODE -ne 0) { throw "Migrations failed." }

    # RLS must be on before the app role touches any tenant table: the seed runs
    # as pharma_app with a tenant context, exactly like production traffic.
    Write-Host "Enabling row-level security and grants..." -ForegroundColor Cyan
    & pnpm db:rls
    if ($LASTEXITCODE -ne 0) { throw "RLS failed." }

    Write-Host "Seeding demo tenant as $AppUser..." -ForegroundColor Cyan
    & pnpm db:seed
    if ($LASTEXITCODE -ne 0) { throw "Seed failed." }
  }
  finally {
    Pop-Location
  }

  Write-Host ""
  Write-Host "Database ready. Start the app with: pnpm dev" -ForegroundColor Green
  Write-Host "Demo logins (password Pharmix#2026):"
  Write-Host "  owner@alshifa.test / manager@alshifa.test / cashier@alshifa.test"
}

switch ($Action) {
  "bootstrap" { Invoke-Bootstrap }
  "init" {
    Initialize-Cluster
    Write-Host "Run 'bootstrap' to apply migrations, seed and RLS."
  }
  "start" { Start-Server }
  "stop" { Stop-Server }
  "status" {
    if (Test-ServerRunning) {
      Write-Host "Running on port $Port (data: $DataDir)." -ForegroundColor Green
    }
    else {
      Write-Host "Not running (data: $DataDir)." -ForegroundColor Yellow
    }
  }
  "reset" {
    if (-not $Force) {
      $answer = Read-Host "Delete $DataDir and recreate the cluster? Type 'yes' to continue"
      if ($answer -ne "yes") {
        Write-Host "Cancelled."
        return
      }
    }
    Stop-Server
    if (Test-Path $DataDir) { Remove-Item -Recurse -Force $DataDir }
    Initialize-Cluster
    Write-Host "Cluster recreated. Run 'bootstrap' to migrate and seed."
  }
}
