# Pharmix platform access

The pharmacy owner uses /app/onboarding. Platform operators sign in separately at /super-admin. No default platform password is shipped.

## Provision the platform once

1. Apply the application migrations. Have the cluster administrator run the following command from the checkout against the intended database. The local setup uses port 5433. Replace the host, port and administrator for managed installations.

   ```powershell
   psql -h localhost -p 5433 -U pharmix_admin -d pharmix -f scripts/platform-role.sql
   ```

   This creates a dedicated login with BYPASSRLS and limited grants. The password prompt sets the database password. The local bootstrap does not retain the cluster administrator password. If unavailable, ask the database administrator to provision the role. Keep the application and migration roles unchanged.

2. Run `pwsh -File scripts/platform-password.ps1` and choose a different password for the operator. Put the printed hash in the API environment. Keep the dollar signs intact. Set all three values in the root private .env or deployment secret store.

   ```dotenv
   PLATFORM_DATABASE_URL=postgresql://pharmix_platform:<url-encoded-db-password>@localhost:5433/pharmix
   PLATFORM_EMAIL=<operator-email>
   PLATFORM_PASSWORD_HASH=<generated-hash>
   ```

3. Restart the API and sign in. A directory read records an event for each returned pharmacy. Support shows branch activity and recent platform actions in read-only mode. Use a support ticket reference for the reason and omit patient details. Owners see the last 100 platform events under Setup & access. Suspension blocks authenticated requests and refresh. Reactivation restores access.

The implementation supports one configured operator. Sessions and throttling are held in the API process. Sessions last 15 minutes and end on process restart. Use a single API instance until shared session storage is configured.

## Neon

For Neon, apply [platform-role-neon.sql](./scripts/platform-role-neon.sql) as
the migration owner after migrations and tenant isolation policies. Grant
the role access to the database, set a generated password through a secure
connection, and enable `LOGIN`. Use its direct connection string for
`PLATFORM_DATABASE_URL`. This role uses narrowly scoped row-level security
policies for the platform directory and audit log.

## Opening data

Import the medicine catalog with barcodes first. Download the CSV templates from Setup & access. Each file accepts up to 500 rows and 95,000 bytes. Stock uses base-unit quantities, pack cost and MRP in PKR, and cost as the initial trade price. Balances must be nonnegative. Import new contacts only. An invalid row rolls back that file. Verify opening totals before completing setup. Once complete, the branch no longer accepts opening imports.
