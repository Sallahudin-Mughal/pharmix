# Bootstrap Pharmix inside an EXISTING PostgreSQL server (Windows).
#
#   powershell -ExecutionPolicy Bypass -File scripts/bootstrap-db.ps1
#
# Prefer `scripts/local-db.ps1`, which creates an isolated cluster on port 5433
# and cannot affect other projects. Use this script only when you deliberately
# want Pharmix in your shared cluster.
#
# Prompts for the PostgreSQL superuser password once. The SQL refuses to touch
# any role or database that was not created by Pharmix (it checks a marker
# comment), so another project's `pharma_owner` / `pharmix` cannot be hijacked.
# The password is never written to disk.

param(
  [string]$PgHost = "localhost",
  [int]$PgPort = 5432,
  [string]$SuperUser = "postgres",
  [string]$OwnerPassword = "change_me",
  [string]$AppPassword = "change_me",
  [string]$Psql = "C:\Program Files\PostgreSQL\17\bin\psql.exe",
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

if (-not (Test-Path $Psql)) {
  throw "psql not found at $Psql. Pass -Psql 'C:\path\to\psql.exe'."
}

if ($DryRun) {
  Write-Host "Dry run - nothing will be changed." -ForegroundColor Yellow
  Write-Host "Target : $PgHost`:$PgPort (superuser: $SuperUser)"
  Write-Host "Create : role pharma_owner (migrations) if absent"
  Write-Host "Create : role pharma_app   (runtime, NOBYPASSRLS) if absent"
  Write-Host "Create : database pharmix owned by pharma_owner if absent"
  Write-Host "Refuse : any of the above that exists without Pharmix's marker comment"
  Write-Host "Then   : pnpm db:deploy, pnpm db:seed, pnpm db:rls"
  return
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

# Run the Prisma steps against the server this script just prepared, even if the
# local `.env` still points at the isolated :5433 cluster. dotenv-cli does not
# override variables that are already set, so these win.
$ownerUrl = "postgresql://{0}:{1}@{2}:{3}/pharmix?schema=public" -f "pharma_owner", $OwnerPassword, $PgHost, $PgPort
$appUrl = "postgresql://{0}:{1}@{2}:{3}/pharmix?schema=public" -f "pharma_app", $AppPassword, $PgHost, $PgPort

Push-Location $repoRoot
try {
  $env:DATABASE_URL = $appUrl
  $env:MIGRATION_DATABASE_URL = $ownerUrl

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
  Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:\MIGRATION_DATABASE_URL -ErrorAction SilentlyContinue
  Pop-Location
}

Write-Host ""
Write-Host "Database ready." -ForegroundColor Green
Write-Host "To run the API against this server, point DATABASE_URL and MIGRATION_DATABASE_URL in .env at $PgHost`:$PgPort."
Write-Host "Demo logins (password Pharmix#2026): owner@alshifa.test / manager@alshifa.test / cashier@alshifa.test"
