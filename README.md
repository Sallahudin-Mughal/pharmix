# Pharmix — Pharmacy Management SaaS

Retail + wholesale pharmacy management. Modular monolith, multi-tenant (shared DB +
`tenant_id` + PostgreSQL row-level security).

**Stack:** Next.js 15 · TypeScript · Tailwind · PostgreSQL 17 · Prisma 6 ·
pnpm workspaces + Turborepo.

| Document                               | Purpose                                                  |
| -------------------------------------- | -------------------------------------------------------- |
| `Pharmacy-SaaS-Implementation-Plan.md` | The 22-phase plan and the D1–D12 design decisions        |
| `DESIGN.md`                            | Soft UI token system extracted from the design reference |
| `README.md`                            | This file — how to run Pharmix (Phase 3)                 |

---

## Repository layout

Follows the plan's _Suggested Folder Structure_:

```
pharmix/
├── apps/
│   ├── api/                        # Server code and database tooling
│   │   ├── next/                   # Active API services, route table and request handler
│   │   ├── prisma/                 # schema.prisma, migrations/, seed.ts, migrate.ts, rls/
│   │   ├── uploads/                # private storage (gitignored, never served statically)
│   │   └── src/                    # Legacy NestJS source retained for rollback
│   │       ├── modules/
│   │       │   └── health/         # GET /api/v1/health
│   │       ├── common/
│   │       │   ├── config/         # env validation (zod)
│   │       │   ├── crypto/         # scrypt password hashing
│   │       │   ├── filters/        # one error shape
│   │       │   ├── interceptors/   # request id + BigInt → JSON
│   │       │   ├── jobs/           # JobService (simple → pg-boss)
│   │       │   ├── logger/         # JSON lines, secret redaction
│   │       │   └── storage/        # StorageService (local disk → S3)
│   │       └── prisma/             # PrismaService (+ tenant extension in Phase 2)
│   └── web/                        # Next.js (PWA from Phase 9)
│       └── src/
│           ├── app/                # public, auth, platform and workspace routes
│           ├── components/ui/      # Soft UI primitives
│           ├── features/           # auth, workspace and landing page
│           └── lib/                # api client (refresh retry), cn()
├── packages/
│   ├── shared/                     # money.ts, json.ts (DTOs/schemas grow per phase)
│   └── ui/                         # tokens.css + tailwind-preset.cjs
├── scripts/                        # database bootstrap (roles, owner vs app)
├── .github/workflows/ci.yml
├── .env.example
└── pnpm-workspace.yaml
```

---

## Quick start

```bash
# 1. install
pnpm install

# 2. database: isolated PostgreSQL cluster on port 5433
#    Own data directory (.pgdata/), own roles, random passwords written to .env.
#    Nothing is added to any PostgreSQL instance already running on 5432.
pnpm db:bootstrap

# 3. run
pnpm dev
#   web: http://localhost:3000
#   api: http://localhost:3000/api/v1/health
```

`db:bootstrap` creates the cluster on first run, then applies migrations, enables
row-level security (with `pharma_app` grants) and finally seeds the demo tenant as
the runtime role. It is safe to re-run. The cluster is not a Windows service: use
`pnpm db:start` / `pnpm db:stop` / `pnpm db:status`, and `pnpm db:reset` to throw the
data directory away and start clean.

**Sign in at http://localhost:3000/login** with pharmacy code `al-shifa` and any
seeded account (password `Pharmix#2026`):

| Email                  | Role    |
| ---------------------- | ------- |
| `owner@alshifa.test`   | Owner   |
| `manager@alshifa.test` | Manager |
| `cashier@alshifa.test` | Cashier |

The pharmacy code is required because email is unique per tenant, not globally.
`/app` is a protected workspace (overview, branches, staff, numbering, business
settings) and `/signup` creates a second pharmacy with its own owner and isolated
data. The demo pharmacy has two branches (`MAIN`, `LHR2`); the cashier sees both in
the switcher but only the staff/settings screens the cashier role allows.

The API boots **without** a database on purpose: `/health` returns `degraded` so the
design surface can be reviewed on a fresh machine.

### Using your existing PostgreSQL server (advanced)

If you deliberately want Pharmix inside the PostgreSQL instance already running on
5432, preview first and then run the guarded bootstrap:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/bootstrap-db.ps1 -DryRun
powershell -ExecutionPolicy Bypass -File scripts/bootstrap-db.ps1
```

The SQL only creates `pharma_owner`, `pharma_app` and the `pharmix` database. If any
of those names already exists **without** Pharmix's marker comment, it aborts rather
than changing another project's password or attaching to its database. The runtime
role is always `NOBYPASSRLS`. The script runs the Prisma steps against the same
server/port it just prepared; afterwards point `DATABASE_URL` and
`MIGRATION_DATABASE_URL` in `.env` at that server (default 5432) to run the API.

---

## Commands

| Command                 | What it does                                                  |
| ----------------------- | ------------------------------------------------------------- |
| `pnpm dev`              | Web + API in watch mode                                       |
| `pnpm build`            | Single Next.js build including /api/v1                        |
| `pnpm lint`             | ESLint 9 flat config, all packages                            |
| `pnpm typecheck`        | `tsc --noEmit` everywhere                                     |
| `pnpm test`             | Unit tests (money, JSON, hashing, slugs, tokens)              |
| `pnpm test:integration` | Boots the API against Postgres: tenancy, roles, numbering     |
| `pnpm db:generate`      | Prisma client                                                 |
| `pnpm db:bootstrap`     | Create/start the isolated cluster + migrate + seed + RLS      |
| `pnpm db:start`         | Start the isolated cluster (port 5433)                        |
| `pnpm db:stop`          | Stop the isolated cluster                                     |
| `pnpm db:status`        | Report whether the isolated cluster is running                |
| `pnpm db:reset`         | Delete `.pgdata/` and recreate the cluster (destructive)      |
| `pnpm db:deploy`        | Migrations **as pharma_owner**                                |
| `pnpm db:migrate`       | `prisma migrate dev` as owner (development)                   |
| `pnpm db:rls`           | Applies `prisma/rls/*.sql` + grants to `pharma_app`           |
| `pnpm db:seed`          | Permission catalogue and local demo data (run after `db:rls`) |

For a new production database, run `pnpm db:deploy`, `pnpm db:rls`, and
`pnpm db:seed` before starting the API. Set `NODE_ENV=production` for seeding
to install role permissions without creating demo accounts.
For platform administrator access, follow [Platform setup](./PLATFORM-SETUP.md).

---

## Single Next.js deployment

Install the full workspace with pnpm 9.15.0 and Node.js 22. Build from the repository
root with `pnpm build` and run `pnpm start`. The Next.js project is in `apps/web`.
When using that as a host project root, include workspace files outside it.
The build generates Prisma Client without migrating or seeding the database.
The browser calls `/api/v1` on the same origin. No API proxy or separate NestJS
process is required. The legacy Railway configuration still targets NestJS.

Set server-side DATABASE_URL (existing runtime role), JWT_SECRET (preserve the
old secret), WEB_ORIGIN and existing optional platform, plan and TTL settings.
Keep deployment secrets private. Verify `/api/v1/health` and sign-in before cutover.
Use persistent private storage at UPLOAD_DIR and UPLOAD_BACKUP_DIR and retain
existing prescription files. The original backup timers, platform sessions and
rate limits assume a long-running Node process. Ephemeral serverless instances
do not guarantee that behavior.

## Phase 3 — branches, roles & document numbers

| Plan task                                   | Status                                                                |
| ------------------------------------------- | --------------------------------------------------------------------- |
| Branches CRUD + working-branch switcher     | done — `/app/branches`, `GET/POST/PATCH/DELETE /api/v1/branches`      |
| Role → permission matrix stored in Postgres | done — `permissions`, `role_permissions`, `@RequirePermissions`       |
| Invite staff + per-branch access            | done — single-use `i1.` link, `/accept-invite`, `user_branch_access`  |
| Feature flags per tenant                    | done — `feature_flags`, defaults by business type, toggle in settings |
| Document sequence service (D5)              | done — `UPDATE … next_no + 1 RETURNING` inside the caller's tx        |
| Web sidebar, branch switcher, user menu     | done — navigation filtered by permission, direct URLs gated           |
| Branch/permission/numbering tests           | 9 Phase 3 integration tests + unit tests                              |

Set `TENANT_PLANS` in the API environment to a JSON object mapping tenant UUIDs to
plan codes and restart the API. Unassigned tenants and ENTERPRISE use business
defaults. RETAIL_BASIC excludes wholesale and prescriptions, RETAIL_PRO excludes
wholesale, and WHOLESALE excludes retail POS and prescriptions. Manual switches
can disable eligible modules. Billing and subscription management follow in Phase 11.

**Done criteria:** a cashier signs in and sees only Overview and Branches (the API
also returns 403 on staff, settings and allocation endpoints); an owner sees every
screen and branch; and 100 parallel `POST /document-sequences/next` calls return
100 unique numbers. `pnpm test:integration` proves all three against real Postgres.

Document numbers are keyed by branch, document type and fiscal year (July–June).
The default prefix is `<BRANCH>-<TYPE>` (e.g. `MAIN-SALE-000001`). `DocumentSequenceService`
exposes `allocate(tx, …)` so a future sale/purchase module takes its number inside
the same transaction as the document — never in a second transaction.

Permissions are explicit (`src/common/auth/permission-catalog.ts`), seeded into the
database and cached in memory at boot. `SUPER_ADMIN` remains a platform role for
Phase 11 and cannot be invited or granted inside a tenant.

---

## Phase 2 — authentication & tenancy

| Plan task                                           | Status                                                        |
| --------------------------------------------------- | ------------------------------------------------------------- |
| Signup creates tenant + owner + directory entry     | done — `POST /api/v1/auth/signup`                             |
| Slug + email + password login                       | done — public directory resolves tenant before auth           |
| Access JWT + opaque refresh tokens (hashed at rest) | done — 15 min access, rotation on refresh, revocation         |
| Password reset                                      | done — one-time token, revokes every session on success       |
| Tenant middleware + AsyncLocalStorage context       | done — bound per request; jobs bind per job                   |
| Prisma tenant extension (`db`, `withTenant`)        | done — `set_config('app.tenant_id')` inside a transaction     |
| RLS migration + `FORCE ROW LEVEL SECURITY`          | done — `pnpm db:rls`; `pharma_app` cannot bypass              |
| Business settings                                   | done — business type + FBR flag, OWNER/MANAGER only           |
| Web auth screens + protected `/app` shell           | done — login, signup, forgot/reset, overview, staff, settings |
| Isolation tests                                     | done — 10 integration tests + unit tests, run in CI           |
| Login throttling and audit trail                    | done — 10 attempts / 15 min per code+email, audited           |

**Done criteria:** two pharmacies sign up, each API session sees only its own
tenant, and `pharma_app` returns zero rows without `app.tenant_id` — including a
blocked cross-tenant insert. Both are exercised by `pnpm test:integration`
(API via supertest plus direct Prisma/SQL checks) against the local cluster.

Auth cookies are `httpOnly` (`pharmix_access`, `pharmix_refresh`), `SameSite=Lax`
and `Secure` in production. The web client never reads a token; on a 401 it calls
`/auth/refresh` once and retries. Password-reset mail uses a development transport
(logs the link, returns `devToken` outside production) until a provider is chosen.

---

## Phase 1 — status

| Plan task                                                            | Status                                                     |
| -------------------------------------------------------------------- | ---------------------------------------------------------- |
| Monorepo (pnpm workspaces + Turborepo)                               | done                                                       |
| NestJS API skeleton + Next.js web skeleton                           | done                                                       |
| PostgreSQL local install / two DB users (D10)                        | done — isolated cluster on :5433; both roles `NOBYPASSRLS` |
| Prisma schema, migration, seed                                       | done — `20261211000000_init` applied; 1 tenant + 3 users   |
| `.env` config + `.env.example`                                       | done                                                       |
| `money.ts` (`toPaisa`, `formatPKR`, `percentOf`, `allocate`) + tests | done — 19 tests                                            |
| BigInt → JSON serializer (API level)                                 | done (`toJsonSafe` + interceptor)                          |
| `StorageService` + `JobService` interfaces                           | done (local disk / in-process, tenant-aware)               |
| ESLint, Prettier, Husky + raw-SQL ban (D10)                          | done                                                       |
| GitHub Actions CI (Postgres service)                                 | workflow ready — first run pending a GitHub push           |
| Environments (local / staging / production)                          | local done; staging + production need hosting              |
| Sentry + structured logging                                          | JSON logging done; Sentry pending a DSN                    |

**Done criteria:** `pnpm dev` runs both apps, migrations apply, money tests pass.
Locally: migrations ✅, seed ✅, RLS ✅, `/health` returns `ok` with a database latency.
Staging auto-deploy is the only outstanding item — it needs a host choice (VPS + PM2/Nginx
or Railway/Render).

RLS is applied and verified on the local cluster: `pharma_app` sees **0** tenant rows
without `app.tenant_id` and **1** row once the tenant context is set. `pharma_owner` and
`pharma_app` are both `NOSUPERUSER`, `NOCREATEDB`, `NOBYPASSRLS`; only the setup-time
`pharmix_admin` (password discarded) was a superuser inside the isolated cluster.

The Phase 1 schema already contained the Phase 2 tables (`tenants`, `users`,
`refresh_tokens`, `audit_logs`) because they are the shared foundation. Phase 2 built
the auth flows, the tenant-scoped Prisma extension and the isolation tests on top.

---

## Design system

Extracted from `Soft UI Design System_ Ivory Surfaces & Cobalt Accents.jpg`
(pixel palette + OCR of the component study) and normalised in `DESIGN.md`:

- **Ivory** `#F5F4E9` paper surfaces · **Charcoal** `#2D3741` ink ·
  **Cobalt** `#0C5CEC` the single accent · **Mist** `#D7E0F0` support.
- Plus Jakarta Sans, 14 px control radius, 24 px cards, warm low-contrast shadows.
- The component and token reference is in `DESIGN.md`.

Rule: a new colour/radius/shadow goes into `packages/ui/src/tokens.css` first, then
`packages/ui/tailwind-preset.cjs`. Components never hardcode a hex.

---

## Golden rules (enforced in code)

1. Every tenant table has `tenant_id` + RLS (`FORCE ROW LEVEL SECURITY`).
2. Stock changes only through `stock_movements`.
3. Money is `bigint` paisa via `packages/shared/money.ts` — never float.
4. Quantity is stored in the smallest unit.
5. Important actions write `audit_logs`.
6. Primary keys are UUIDs.
7. `$queryRawUnsafe` / `$executeRawUnsafe` are banned by ESLint (one justified exception:
   the committed RLS DDL script).

## Retail operations

Use **POS → Customers** to register a customer and select **Use for sale**. Enter a partial payment or choose **Full credit** and confirm the outstanding amount. Collections apply to the oldest outstanding branch invoices first unless an invoice is selected. **Receipts** searches the signed-in cashier's branch sales. Returns use base units from a single receipt line. A credit note reduces the original invoice balance before recording a refund. Staff must settle refunds using the selected cash, card or wallet method. No payment gateway is connected.

**Shift** opens a till with a float. The first sale, return or collection starts one with zero float if necessary. Count the drawer to close. Each report includes the opening cash, sales, collections, refunds, expected cash and difference.

### Private prescription storage

Enable prescriptions for the pharmacy and upload a JPEG or PNG through **Receipts**. The API re-encodes it as JPEG and strips metadata. Keep both upload and backup directories outside public web roots. The server copies committed images from `UPLOAD_DIR/prescriptions` at startup and every 24 hours to `UPLOAD_BACKUP_DIR/prescriptions`. The development fallback is `UPLOAD_DIR/backup/prescriptions` on the same disk. Mount a separate restricted, encrypted backup volume in production. Back up PostgreSQL alongside the images. To restore, recover both the database and the matching tenant folders with their original names. Verify using an authenticated receipt.

The application keeps originals of the sanitized images and backup copies until an authorized retention review. Before production, agree a retention period and a deletion procedure covering both stores. No automatic purge runs.
