# Pharmix — Pharmacy Management SaaS

Retail + wholesale pharmacy management. Modular monolith, multi-tenant (shared DB +
`tenant_id` + PostgreSQL row-level security).

**Stack:** Next.js 15 · TypeScript · Tailwind · NestJS 11 · PostgreSQL 17 · Prisma 6 ·
pnpm workspaces + Turborepo.

| Document                               | Purpose                                                  |
| -------------------------------------- | -------------------------------------------------------- |
| `Pharmacy-SaaS-Implementation-Plan.md` | The 22-phase plan and the D1–D12 design decisions        |
| `DESIGN.md`                            | Soft UI token system extracted from the design reference |
| `README.md`                            | This file — how to run Phase 1                           |

---

## Repository layout

Follows the plan's _Suggested Folder Structure_:

```
pharmix/
├── apps/
│   ├── api/                        # NestJS
│   │   ├── prisma/                 # schema.prisma, migrations/, seed.ts, migrate.ts, rls/
│   │   ├── uploads/                # private storage (gitignored, never served statically)
│   │   └── src/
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
│           ├── app/                # routes: /, /design
│           ├── components/ui/      # Soft UI primitives
│           ├── features/           # foundation, design-study
│           └── lib/                # api client, cn()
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

# 2. database (PostgreSQL 17 already installed locally)
#    Creates pharma_owner + pharma_app, the database, then migrates, seeds, enables RLS.
powershell -ExecutionPolicy Bypass -File scripts/bootstrap-db.ps1

# 3. run
pnpm dev
#   web: http://localhost:3000
#   api: http://localhost:4000/api/v1/health
```

Demo logins (created by the seed, password `Pharmix#2026`):
`owner@alshifa.test` · `manager@alshifa.test` · `cashier@alshifa.test`.
Auth endpoints land in Phase 2; the rows are there so Phase 2 starts with data.

The API boots **without** a database on purpose: `/health` returns `degraded` so the
design surface can be reviewed on a fresh machine.

### Manual database setup

If you prefer to do it by hand:

```sql
CREATE ROLE pharma_owner LOGIN PASSWORD 'change_me';
CREATE ROLE pharma_app   LOGIN PASSWORD 'change_me' NOBYPASSRLS;
CREATE DATABASE pharmix OWNER pharma_owner;
```

Then copy `.env.example` to `.env` and run `pnpm db:deploy && pnpm db:seed && pnpm db:rls`.

---

## Commands

| Command            | What it does                                                   |
| ------------------ | -------------------------------------------------------------- |
| `pnpm dev`         | Web + API in watch mode                                        |
| `pnpm build`       | Turborepo build (shared → api + web)                           |
| `pnpm lint`        | ESLint 9 flat config, all packages                             |
| `pnpm typecheck`   | `tsc --noEmit` everywhere                                      |
| `pnpm test`        | Vitest (money, JSON boundary, password hashing)                |
| `pnpm db:generate` | Prisma client                                                  |
| `pnpm db:deploy`   | Migrations **as pharma_owner**                                 |
| `pnpm db:migrate`  | `prisma migrate dev` as owner (development)                    |
| `pnpm db:seed`     | Demo tenant + users                                            |
| `pnpm db:rls`      | Applies `prisma/rls/*.sql` (Phase 2 turns this on permanently) |

---

## Phase 1 — status

| Plan task                                                            | Status                                        |
| -------------------------------------------------------------------- | --------------------------------------------- |
| Monorepo (pnpm workspaces + Turborepo)                               | done                                          |
| NestJS API skeleton + Next.js web skeleton                           | done                                          |
| PostgreSQL local install / two DB users (D10)                        | script ready — run `scripts/bootstrap-db.ps1` |
| Prisma schema, migration, seed                                       | done (`20261211000000_init`)                  |
| `.env` config + `.env.example`                                       | done                                          |
| `money.ts` (`toPaisa`, `formatPKR`, `percentOf`, `allocate`) + tests | done — 19 tests                               |
| BigInt → JSON serializer (API level)                                 | done (`toJsonSafe` + interceptor)             |
| `StorageService` + `JobService` interfaces                           | done (local disk / in-process, tenant-aware)  |
| ESLint, Prettier, Husky + raw-SQL ban (D10)                          | done                                          |
| GitHub Actions CI (Postgres service)                                 | done                                          |
| Environments (local / staging / production)                          | local done; staging + production need hosting |
| Sentry + structured logging                                          | JSON logging done; Sentry pending a DSN       |

**Done criteria:** `pnpm dev` runs both apps, migrations apply, money tests pass.
Staging auto-deploy is the only outstanding item — it needs a host choice (VPS + PM2/Nginx
or Railway/Render).

The Phase 1 schema already contains the Phase 2 tables (`tenants`, `users`,
`refresh_tokens`, `audit_logs`) because they are the shared foundation; Phase 2 adds the
auth flows, the tenant-scoped Prisma extension and the isolation tests.

---

## Design system

Extracted from `Soft UI Design System_ Ivory Surfaces & Cobalt Accents.jpg`
(pixel palette + OCR of the component study) and normalised in `DESIGN.md`:

- **Ivory** `#F5F4E9` paper surfaces · **Charcoal** `#2D3741` ink ·
  **Cobalt** `#0C5CEC` the single accent · **Mist** `#D7E0F0` support.
- Plus Jakarta Sans, 14 px control radius, 24 px cards, warm low-contrast shadows.
- Live reference: **http://localhost:3000/design**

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
