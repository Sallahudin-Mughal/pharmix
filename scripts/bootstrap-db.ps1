# Bootstrap the local Pharmix database (Windows).
#
#   powershell -ExecutionPolicy Bypass -File scripts/bootstrap-db.ps1
#
# Prompts for the PostgreSQL superuser password once, creates both roles
# (pharma_owner for migrations, pharma_app for the app), creates the database,
# then applies migrations, seeds demo data and enables RLS.
#
# The password is never written to disk.

param(
  [string]$PgHost = "localhost",
  [int]$PgPort = 5432,
  [string]$SuperUser = "postgres",
  [string]$OwnerPassword = "change_me",
  [string]$AppPassword = "change_me",
  [string]$Psql = "C:\Program Files\PostgreSQL\17\bin\psql.exe"
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path $Psql)) {
  throw "psql not found at $Psql. Pass -Psql 'C:\path\to\psql.exe'."
}

$secure = Read-Host "Password for PostgreSQL superuser '$SuperUser'" -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
)

try {
  Write-Host "Creating roles and database..." -ForegroundColor Cyan
  & $Psql -U $SuperUser -h $PgHost -p $PgPort -d postgres `
    -v "owner_password=$OwnerPassword" `
    -v "app_password=$AppPassword" `
    -f (Join-Path $PSScriptRoot "bootstrap-roles.sql")

  if ($LASTEXITCODE -ne 0) { throw "Role bootstrap failed (exit $LASTEXITCODE)." }
}
finally {
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}

Push-Location $repoRoot
try {
  Write-Host "Applying migrations as pharma_owner..." -ForegroundColor Cyan
  pnpm db:deploy
  if ($LASTEXITCODE -ne 0) { throw "Migrations failed." }

  Write-Host "Seeding demo tenant..." -ForegroundColor Cyan
  pnpm db:seed
  if ($LASTEXITCODE -ne 0) { throw "Seed failed." }

  Write-Host "Enabling row-level security..." -ForegroundColor Cyan
  pnpm db:rls
  if ($LASTEXITCODE -ne 0) { throw "RLS failed." }
}
finally {
  Pop-Location
}

Write-Host ""
Write-Host "Database ready. Start the app with: pnpm dev" -ForegroundColor Green
Write-Host "Demo logins (password Pharmix#2026): owner@alshifa.test / manager@alshifa.test / cashier@alshifa.test"
