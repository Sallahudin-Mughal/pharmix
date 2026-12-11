# Pharmacy Management SaaS — Implementation Plan

**Retail + Wholesale | Multi-tenant SaaS Web Application**

---

## Overview

| Item            | Decision                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------- |
| Product         | Pharmacy management SaaS (Retail + Wholesale)                                                   |
| Architecture    | Modular monolith, multi-tenant (shared DB + `tenant_id` + PostgreSQL RLS)                       |
| Frontend        | Next.js + TypeScript + Tailwind + TanStack Query (PWA for offline POS)                          |
| Backend         | NestJS (Node.js + TypeScript)                                                                   |
| Database        | PostgreSQL                                                                                      |
| ORM             | **Prisma** (schema + migrations)                                                                |
| Currency        | **PKR**, DB mein **paisa** (integer, `BigInt`)                                                  |
| Storage         | Local disk, `StorageService` interface ke peeche (baad mein S3 par switch)                      |
| Background jobs | Pehle simple / synchronous; zaroorat par **pg-boss** (Postgres-based queue, Redis nahi chahiye) |
| Infra           | Local Postgres install; deploy VPS (PM2 + Nginx) ya Railway/Render par; GitHub Actions CI/CD    |
| Business types  | `RETAIL`, `WHOLESALE`, `BOTH` (feature flags se control)                                        |

### Abhi nahi, baad mein (jab zaroorat ho)

| Cheez      | Kab add karein                                | Tayyari abhi se                                                    |
| ---------- | --------------------------------------------- | ------------------------------------------------------------------ |
| **Docker** | Jab team barhe ya multiple servers hon        | `.env` based config, koi machine-specific path nahi                |
| **S3**     | Jab files zyada hon ya multiple servers hon   | Sab file upload `StorageService` ke through, direct `fs` call nahi |
| **Redis**  | Jab heavy reports / queues / caching slow hon | Jobs ek `JobService` ke through, taake baad mein BullMQ lag sake   |

### Har phase ka rule

- Har phase **1–2 hafte** ka hai, aur har phase ke end par **kuch working aur testable** hona chahiye.
- Har phase ke 3 hisse hain: **Tasks**, **Database tables**, aur **Done criteria**.
- Agla phase tab shuru ho jab pichle phase ke **Done criteria** poore hon.
- Har feature ke saath unit tests aur API tests likhe jayein.

### Golden rules (poore project mein)

1. Har table mein `tenant_id` ho, aur RLS se enforce ho (`FORCE ROW LEVEL SECURITY` ke saath).
2. Stock kabhi direct edit nahi hoga. Har change `stock_movements` mein ek row hogi.
3. Har amount **paisa mein `BigInt`** ho (Rs 1,234.50 = `123450`). Kabhi float nahi. Saara hisaab sirf `packages/shared/money.ts` se.
4. Quantity hamesha **smallest unit** (tablet/piece) mein store ho.
5. Har important action (price change, delete, discount) `audit_logs` mein jaye.
6. Primary keys UUID hon (offline sync ke liye zaroori).
7. Sale ke waqt cost, price, tax rate aur MRP ka **snapshot** `sale_items` mein save ho. Purane records kabhi recalculate nahi honge.
8. Har document number `document_sequences` se aaye, usi transaction ke andar.
9. Tax rates kabhi code mein hardcode nahi honge. Hamesha `tax_rules` table se aayenge.
10. `$queryRawUnsafe` / `$executeRawUnsafe` par pabandi (ESLint rule).

---

## Design Decisions (Phase 1 se pehle tay shuda)

Yeh 12 faisle database ki buniyad hain. Baad mein badalne ka matlab data migration hai, is liye yeh pehle se tay kar diye gaye hain. Har faisle ke saath likha hai ke kis phase mein implement hoga.

### D1. Money: PKR, paisa mein integer

- **Faisla:** har amount (price, discount, tax, total, payment, ledger) DB mein `BigInt` paisa. `Int` nahi, kyunke us ki had sirf ~2.14 crore rupay hai.
- **Percentages** (tax, discount) basis points mein integer: 17% = `1700`, 17.5% = `1750`.
- **Tablet ki cost:** batch par pack cost (paisa) + pack size save ho. Per-tablet cost save nahi hogi. Sale ke waqt line ki cost nikaal kar ek dafa round ho.
- **Rounding:** line level par round-half-up. Bill poore rupay tak round ho sakta hai; farq `round_off` field mein.
- **Bill discount ka batwara:** `allocate()` (largest remainder) se, taake items ka total bill ke barabar rahe.
- **API:** `BigInt` ko JSON mein number bana kar bhejna (90 kharab paisa tak safe).
- **Kab:** Phase 1 (`money.ts`), har phase mein use.

### D2. Profit / COGS: batch ki asal cost + snapshot

- **Faisla:** profit usi batch ki asal cost se jo bika (FEFO se batch chuna jata hai, cost usi batch ki).
- `sale_items` mein snapshot: `batchId`, `unitPricePaisa`, `discountPaisa`, `taxRateBps`, `taxPaisa`, `lineTotalPaisa`, `costTotalPaisa`, `mrpPaisa`, `priceListId`.
- Bonus qty ki cost bhi `costTotalPaisa` mein shamil ho.
- **Profit formula:** `SUM(lineTotal − tax) − SUM(costTotal)`.
- **Kab:** Phase 5 (batch cost), Phase 7 (snapshot), Phase 10 (reports).

### D3. Tax model: rules table, hardcode nahi

- Medicine par `taxCategoryId` + `isTaxInclusive`.
- `tax_rules` table: `code` (SALES_TAX, FURTHER_TAX, ADV_236G, ADV_236H), category, buyer type (FILER / NON_FILER / UNREGISTERED / ANY), `rateBps`, `validFrom`, `validTo`.
- Customer par `ntn`, `strn`, `filerStatus`.
- Har sale ka tax `sale_taxes` table mein (code, base, rate, amount). Invoice par yahi print ho.
- **MRP check:** bechne ki qeemat MRP se zyada ho to sale block.
- Rates aur applicability ek CA se confirm karwa kar `tax_rules` mein bharein (har budget ke baad update).
- **Kab:** Phase 0 (CA se confirm), Phase 4 (fields + tables), Phase 7 (retail tax + MRP), Phase 15 (wholesale taxes).

### D4. FBR: fields abhi, integration jab zaroorat ho

- `sales` par abhi se: `fbrInvoiceNo`, `fbrStatus` (NOT_REQUIRED / PENDING / SYNCED / FAILED), `isOffline`, `fbrSyncedAt`.
- Item par HS code aur unit of measure field.
- Tenant setting: `fbrIntegrationRequired`.
- Offline invoices ko 24 ghante mein upload karne ke liye queue ka design.
- **Kab:** Phase 0 (interview mein poochein: kya FBR-integrated hain?), Phase 4 + 7 (fields), Phase 8 (sandbox integration, **agar** pilot customer integrated hai), Phase 21 (production certification).

### D5. Document numbering

- `document_sequences` table: tenant + branch + docType + fiscalYear → prefix + `nextNo`.
- Doc types: SALE, WSALE, PO, GRN, CREDIT_NOTE, CHALLAN, RECEIPT, TRANSFER.
- Fiscal year July–June (`"2026-27"`).
- Number usi transaction mein `UPDATE ... SET next_no = next_no + 1 RETURNING` se.
- **Offline bills:** temporary number (device code + device sequence, maslan `D3-000045`); sync par asal number.
- **Kab:** Phase 3 (table + service), Phase 5 se har document use kare.

### D6. Ledger + payment allocation

- Customer aur supplier dono ke liye ek system:
  - `ledger_entries` (party type, party id, document, debit, credit, date)
  - `payments` (amount, method, date, party)
  - `payment_allocations` (payment_id, document_id, amount)
- Invoice par `paidPaisa` + `status` (UNPAID / PARTIAL / PAID).
- Payment by default sab se purane invoice par (FIFO), user manually bhi chun sake.
- Aging (30/60/90) baqi raqam par, invoice date se.
- Salesman recovery bhi `payments` hi hai (collectedBy = salesman).
- **Kab:** Phase 5 (supplier), Phase 8 (customer), Phase 13/18/19 (wholesale).

### D7. Wholesale stock reservation

- `stock_reservations` (order item, batch/medicine, qty, status, expiresAt).
- Order approve hone par reserve, invoice ban kar stock out, cancel/expire par release.
- Order booker ko **available = on_hand − reserved** dikhe.
- **Kab:** Phase 17.

### D8. Location-aware stock movements

- `stock_movements` mein `fromBranchId` / `toBranchId` (ya location) abhi se.
- Transfer ke liye `IN_TRANSIT` state: dispatch par source se out → in-transit; receive par in-transit → destination.
- Stock valuation report in-transit stock bhi dikhaye.
- **Kab:** Phase 6 (columns), Phase 20 (transfers).

### D9. Offline POS conflict policy

- **Negative stock:** batch par `CHECK (qty >= 0)` nahi lagega. Offline sync se stock negative ho to `stock_exceptions` mein entry + manager ko alert. Online sale negative ki ijazat nahi.
- **Stale batch** (offline mein batch expire/return ho gaya): sale accept, `stock_exceptions` mein flag, manager review.
- **Business date:** server sync ke waqt tay kare. Device time bhi save ho; 10 minute se zyada farq par flag.
- **Devices:** `devices` table (registration), `sync_cursors` (catalog delta sync), har device ka apna sequence.
- **Idempotency:** client UUID se, same sale dobara save nahi hogi.
- **Patient data:** prescription images device par encrypted hon aur sync ke baad device se delete.
- **Kab:** Phase 9 se pehle yeh policy final ho.

### D10. Prisma + RLS hifazat

- **Do DB users:** `pharma_owner` (sirf migrations), `pharma_app` (app; owner nahi, BYPASSRLS nahi). Do alag connection strings: `DATABASE_URL`, `MIGRATION_DATABASE_URL`.
- Har tenant table par `ENABLE` + `FORCE ROW LEVEL SECURITY` + `tenant_isolation` policy (`USING` + `WITH CHECK`).
- Prisma extension har query ko transaction mein `set_config('app.tenant_id', ..., true)` ke saath chalaye. Lambe transactions (bill save) mein pehli line yahi ho.
- Background jobs: har job ke saath `tenantId`, job pehle tenant set kare.
- Super-admin: alag DB role (BYPASSRLS), har access `audit_logs` mein, tenant ko bhi nazar aaye.
- ESLint rule: `$queryRawUnsafe` / `$executeRawUnsafe` ban.
- Test: Tenant A ke token / session se Tenant B ka data (API + direct DB) khali aaye; CI mein har dafa.
- **Kab:** Phase 1 (users, ESLint), Phase 2 (RLS + extension + tests), Phase 11 (super-admin role).

### D11. Prescription files ki hifazat

- `uploads/` kabhi public folder ya Nginx static route se serve nahi hoga.
- Files sirf authenticated API route se milein (tenant + permission check).
- Upload par: MIME check (asal file content se), size limit (maslan 5 MB), EXIF data strip.
- Retention policy (maslan 5 saal) + `uploads/` daily backup mein shamil.
- **Kab:** Phase 8.

### D12. Opening balances + data migration

- Onboarding import mein:
  - opening stock **batches ke saath** (batch no, expiry, cost, MRP)
  - customers + opening balance
  - suppliers + opening balance
- Opening entries alag movement / ledger type: `OPENING`.
- Go-live **cutover checklist**: purane system mein last sale, stock count, import, verify, phir naye system par pehli sale. Beech mein freeze period.
- **Kab:** Phase 11 (import wizard), Phase 12 (cutover har pilot customer ke saath).

---

## Stage A — Foundation

### Phase 0: Discovery & Design (1–2 hafte)

**Tasks**

- [ ] 5–10 pharmacies aur 2–3 wholesalers se interview (unka current process, problems)
- [ ] Interview mein poochein: kya FBR POS se integrated hain? (D4)
- [ ] Final MVP feature list freeze karna
- [ ] Main screens ke wireframes (Figma): Login, Dashboard, POS, Purchase, Stock, Invoice
- [ ] Tax/compliance: CA se tax categories, rates, 236G/236H, further tax confirm (D3); DRAP rules, MRP
- [ ] Naming, branding, domain

**Done criteria:** Approved wireframes + signed-off MVP scope document + tax rules ki list.

---

### Phase 1: Project Setup & DevOps (1 hafta)

**Tasks**

- [ ] Monorepo setup (Turborepo / pnpm workspaces): `apps/web`, `apps/api`, `packages/shared`
- [ ] NestJS API skeleton + Next.js web skeleton
- [ ] PostgreSQL local install (ya free managed DB: Neon / Supabase)
- [ ] Do DB users: `pharma_owner` (migrations) aur `pharma_app` (app) (D10)
- [ ] Prisma setup: `schema.prisma`, `prisma migrate dev`, seed script
- [ ] `.env` config (`DATABASE_URL`, `MIGRATION_DATABASE_URL`, `JWT_SECRET`, `UPLOAD_DIR`) + `.env.example`
- [ ] `packages/shared/money.ts`: `toPaisa`, `formatPKR`, `percentOf`, `allocate` + unit tests (D1)
- [ ] BigInt → JSON serializer (API level)
- [ ] `StorageService` (local disk implementation) aur `JobService` (simple implementation) interfaces
- [ ] ESLint, Prettier, Husky (pre-commit) + `$queryRawUnsafe` / `$executeRawUnsafe` ban rule (D10)
- [ ] GitHub Actions: lint → test → build (CI mein Postgres service container)
- [ ] Environments: `local`, `staging`, `production`
- [ ] Error tracking (Sentry) + basic logging

**Done criteria:** `pnpm dev` se API + Web dono chal jayein, Prisma migration chale, money tests pass hon, aur staging par auto-deploy ho.

---

### Phase 2: Authentication & Multi-Tenancy (1–2 hafte)

**Tasks**

- [ ] Signup flow: business create → owner user create
- [ ] Login, logout, JWT access + refresh tokens
- [ ] Forgot / reset password (email)
- [ ] Tenant resolution middleware (har request par `tenant_id` set ho)
- [ ] RLS SQL migration: har tenant table par `ENABLE` + `FORCE ROW LEVEL SECURITY` + `tenant_isolation` policy (D10)
- [ ] Prisma extension: har query transaction mein `set_config('app.tenant_id', ..., true)` ke saath
- [ ] `JobService` mein tenant context (har job ke saath `tenantId`)
- [ ] `business_type` setting (RETAIL / WHOLESALE / BOTH) + `fbrIntegrationRequired` setting (D4)
- [ ] Tenant isolation ke automated tests: API + direct DB, dono (CI mein)

**Tables:** `tenants`, `users`, `refresh_tokens`, `audit_logs`

**Done criteria:** Do alag businesses sign up karein aur ek doosre ka data kisi bhi tarah access na ho sake: API se bhi nahi, `pharma_app` user ki seedhi DB query se bhi nahi (tests pass).

---

### Phase 3: Branches, Roles & Permissions (1 hafta)

**Tasks**

- [ ] Branch CRUD (har tenant ki kam az kam 1 branch, branch ka short code jaise `LHR1`)
- [ ] Roles: Owner, Manager, Pharmacist, Cashier (+ baad mein Salesman, Delivery)
- [ ] Permission-based guards (e.g. `sale.discount.above_10`, `stock.adjust`)
- [ ] User invite karna, branch access assign karna
- [ ] Feature flag system (business_type + plan ke hisaab se modules show/hide)
- [ ] `DocumentSequenceService`: branch + docType + fiscal year (July–June) wise numbering, transaction ke andar (D5)
- [ ] App layout: sidebar, branch switcher, user menu

**Tables:** `branches`, `roles`, `permissions`, `role_permissions`, `user_branch_access`, `feature_flags`, `document_sequences`

**Done criteria:** Cashier login kare to sirf allowed screens dikhein; owner sab dekh sake. 100 parallel requests mein koi document number duplicate na ho.

---

## Stage B — Core Inventory

### Phase 4: Medicine Catalog (1–2 hafte)

**Tasks**

- [ ] Medicine master: brand name, generic name, form, strength, manufacturer, barcode, category
- [ ] Schedule / controlled-drug flag, prescription-required flag
- [ ] Unit conversions (Carton → Box → Strip → Tablet)
- [ ] Tax fields: `taxCategoryId`, `isTaxInclusive`, HS code, unit of measure (D3, D4)
- [ ] `tax_categories` + `tax_rules` tables aur admin screen (Phase 0 ki CA list se bharein)
- [ ] **Global catalog** (shared) + tenant ka apna override (price, custom items)
- [ ] Fast search (Postgres trigram): brand, generic, barcode
- [ ] Excel/CSV import with validation and error report
- [ ] Manufacturers & categories CRUD

**Tables:** `global_medicines`, `medicines` (tenant), `medicine_units`, `manufacturers`, `categories`, `tax_categories`, `tax_rules`

**Done criteria:** 10,000 medicines import ho jayein, search 200ms ke andar result de, aur har medicine ki tax category ho.

---

### Phase 5: Suppliers & Purchasing (1–2 hafte)

**Tasks**

- [ ] Supplier CRUD (contact, NTN, STRN, payment terms)
- [ ] Purchase Order (PO) create, approve, send (PDF), `document_sequences` se number
- [ ] Goods Receipt (GRN): batch no, expiry, **pack cost (paisa) + pack size**, MRP, TP, bonus qty (D1)
- [ ] GRN post hone par stock batches create hon + `stock_movements` entries
- [ ] Purchase return to supplier
- [ ] **Ledger system** (D6): `ledger_entries`, `payments`, `payment_allocations`; GRN par supplier ledger credit, payment par debit + allocation

**Tables:** `suppliers`, `purchase_orders`, `purchase_order_items`, `grns`, `grn_items`, `purchase_returns`, `ledger_entries`, `payments`, `payment_allocations`

**Done criteria:** GRN post karne par stock sahi batch, expiry aur cost ke saath system mein aa jaye; supplier ka balance aur har GRN ka paid / unpaid status sahi dikhe.

---

### Phase 6: Inventory Core (1–2 hafte)

**Tasks**

- [ ] Stock view: branch-wise, medicine-wise, batch-wise
- [ ] `stock_movements` ledger (append-only) with `fromBranchId` / `toBranchId` + movement types (PURCHASE, SALE, SALE_BONUS, RETURN, ADJUST, OPENING, TRANSFER_OUT, TRANSFER_IN, OFFLINE_RECON) (D8)
- [ ] Current stock calculation (ledger se reconcile)
- [ ] Stock adjustment (damage, loss, count correction) with reason + approval
- [ ] FEFO logic (earliest expiry batch pehle select ho)
- [ ] Expired stock sale block
- [ ] Alerts: low stock (reorder level), near expiry (30/60/90 din)
- [ ] Stock count / physical audit screen
- [ ] `stock_exceptions` table (negative / stale batch cases ke liye) (D9)

**Tables:** `stock_batches`, `stock_movements`, `stock_adjustments`, `reorder_levels`, `stock_exceptions`

**Done criteria:** Kisi bhi medicine ka stock ledger se exact reconcile ho, aur expiry alerts kaam karein.

---

## Stage C — Retail MVP

### Phase 7: Retail POS (Online) (2 hafte)

**Tasks**

- [ ] Fast billing screen (keyboard shortcuts, barcode scanner support)
- [ ] Unit-wise sale (tablet, strip, box)
- [ ] Auto batch selection (FEFO), manual override option
- [ ] Discount (item + bill level) with permission limits; bill discount `allocate()` se items mein (D1)
- [ ] **Snapshot fields** `sale_items` mein: batch, price, discount, tax rate, tax, line total, cost total, MRP (D2)
- [ ] Tax calculation `tax_rules` se + `sale_taxes` mein save (D3)
- [ ] **MRP se zyada price par sale block** (D3)
- [ ] Bill `round_off` (poore rupay tak) (D1)
- [ ] Invoice number `document_sequences` se, sale ke transaction ke andar (D5)
- [ ] FBR fields (`fbrStatus` etc.) save hon (D4)
- [ ] Payment methods: cash, card, mobile wallet, split payment
- [ ] Concurrency safety: batch row lock (`SELECT ... FOR UPDATE`) on sale commit; online sale par negative stock ki ijazat nahi
- [ ] Hold bill / resume bill

**Tables:** `sales` (`sale_type = RETAIL`), `sale_items`, `sale_taxes`, `sale_payments`

**Done criteria:** Ek cashier 1 minute mein 5 items ka bill bana sake, stock sahi minus ho, aur bill ka total, tax aur round-off paise paise tak sahi ho.

---

### Phase 8: Receipts, Returns & Retail Customers (1 hafta)

**Tasks**

- [ ] Thermal receipt (80mm/58mm) + A4 invoice print
- [ ] Sale return / refund (original batch mein stock wapas, original snapshot cost se) + credit note number
- [ ] Walk-in + registered customers
- [ ] Credit sale (udhaar): `ledger_entries` + `payments` + `payment_allocations` (D6)
- [ ] Prescription image upload (D11): authenticated route se serve, MIME check, size limit, EXIF strip; `uploads/` backup mein
- [ ] Shift / day close (cash counting, cashier closing report)
- [ ] FBR sandbox integration + offline invoice 24-ghante upload queue — **sirf agar** pilot customer FBR-integrated hai (D4)

**Tables:** `sale_returns`, `customers`, `prescriptions`, `shifts` (customer ledger = `ledger_entries`)

**Done criteria:** Return, print, aur day close poora flow kaam kare; prescription file bina login ke kisi URL se na khule.

---

### Phase 9: Offline POS (1–2 hafte)

> Pehle D9 ki conflict policy final karein, phir yeh phase shuru karein.

**Tasks**

- [ ] PWA setup (service worker, installable)
- [ ] Device registration (`devices`) + catalog delta sync (`sync_cursors`)
- [ ] Medicines + stock ka local cache (IndexedDB / Dexie)
- [ ] Offline sales queue (client-generated UUIDs) + device-wise temporary bill number (D5)
- [ ] Idempotent sync API (same sale do baar save na ho)
- [ ] Conflict handling (D9): negative stock aur stale batch → `OFFLINE_RECON` movement + `stock_exceptions` + manager alert
- [ ] Business date server tay kare; device time save + 10 min se zyada farq par flag
- [ ] Device par prescription images encrypted; sync ke baad delete
- [ ] Online/offline status indicator

**Tables:** `devices`, `sync_cursors`

**Done criteria:** Internet band karke 20 bills banein, internet aaye to sab sahi sync hon, koi duplicate na ho, aur har conflict manager ki exception list mein dikhe.

---

### Phase 10: Basic Reports & Dashboard (1 hafta)

**Tasks**

- [ ] Dashboard: aaj ki sale, profit, low stock, near expiry
- [ ] Reports: daily/monthly sales, profit (snapshot se, D2), stock valuation (batch cost se), expiry, dead stock, purchase, tax summary
- [ ] Filters (date, branch, user) + Excel/PDF export
- [ ] Reports pehle direct SQL + proper indexes se; slow hon to `JobService` (pg-boss) se background mein generate

**Done criteria:** Owner apne business ka poora din ka hisaab dashboard se dekh sake, aur pichle mahine ka profit batch cost badalne ke baad bhi wahi rahe.

---

### Phase 11: SaaS Billing, Onboarding & Super Admin (1–2 hafte)

**Tasks**

- [ ] Plans: Retail Basic, Retail Pro, Wholesale, Enterprise (limits: branches, users, features)
- [ ] Free trial (e.g. 14 din)
- [ ] Subscription payment (Stripe / JazzCash / Easypaisa / bank transfer manual approve)
- [ ] Unpaid account → grace period → read-only mode
- [ ] Onboarding wizard (D12): business info → branch → **opening stock batches ke saath** (batch, expiry, cost, MRP) → customers + opening balance → suppliers + opening balance → first sale
- [ ] Super-admin panel: tenants list, plans, usage, suspend/activate, support login — alag DB role, har access audited aur tenant ko nazar aaye (D10)

**Tables:** `plans`, `subscriptions`, `subscription_invoices`, `usage_metrics`

**Done criteria:** Naya customer khud sign up kare, trial le, apna purana stock aur balances import kare, pay kare, aur bina help ke start kare.

---

### Phase 12: Retail Pilot Launch (2–4 hafte)

**Tasks**

- [ ] 3–5 real pharmacies par pilot
- [ ] Har pilot ke liye cutover checklist (D12): purane system ki last sale → stock count → import → verify → pehli sale
- [ ] Daily backups (DB + `uploads/`) + restore test
- [ ] Monitoring, uptime alerts
- [ ] User feedback collect aur critical bugs fix
- [ ] Help docs / training videos (Urdu + English)

**Done criteria:** Pilot pharmacies 2 hafte tak purana system chhor kar sirf yeh software use karein.

> **Milestone 1: Retail version live aur paid.**

---

## Stage D — Wholesale Module

### Phase 13: Wholesale Customers & Credit Control (1 hafta)

**Tasks**

- [ ] Customer types: pharmacy, clinic, hospital, distributor
- [ ] Drug license number + expiry; expired license par sale block/warning
- [ ] NTN / STRN / `filerStatus` fields (tax rules ke liye) (D3)
- [ ] Credit limit + credit days; limit cross hone par warning/block
- [ ] Payment receiving + allocation (D6 wala system)

**Tables:** `customer_types`, `customers` (extended)

**Done criteria:** Credit limit se zyada sale par system rok de (permission ke baghair).

---

### Phase 14: Price Lists & Schemes (1 hafta)

**Tasks**

- [ ] Multiple price lists (TP, special rate, hospital rate)
- [ ] Customer ko price list assign karna
- [ ] Trade discount (% per item / per customer)
- [ ] Bonus schemes (e.g. 10+1, buy X get Y) with validity dates
- [ ] Bonus qty ka stock minus (`SALE_BONUS` movement) + cost `costTotalPaisa` mein (D2)

**Tables:** `price_lists`, `price_list_items`, `schemes`, `scheme_items`

**Done criteria:** Ek hi medicine do customers ko alag rate aur scheme ke saath bike, aur profit report sahi ho.

---

### Phase 15: Wholesale Invoicing (1–2 hafte)

**Tasks**

- [ ] Wholesale invoice screen (customer-first, box/carton units)
- [ ] Auto price list + scheme apply
- [ ] Sales tax invoice (NTN/STRN ke saath) — A4 format
- [ ] Buyer ke filer status ke hisaab se sales tax, further tax, 236G/236H advance tax `tax_rules` se (D3)
- [ ] Batch + expiry invoice par print ho
- [ ] Invoice edit/cancel with audit + permission

**Tables:** `sales` (`sale_type = WHOLESALE`), `sale_items` (+ `bonus_qty`, `trade_discount`, `price_list_id`)

**Done criteria:** 50 items ka wholesale invoice bane, sahi tax aur bonus ke saath print ho.

---

### Phase 16: Returns & Expiry Claims (1 hafta)

**Tasks**

- [ ] Customer (retailer) se return: expired, damaged, near-expiry
- [ ] Return ka credit note (numbered) + ledger adjustment
- [ ] Company/supplier se expiry claim create karna
- [ ] Claim status tracking (pending, approved, settled)

**Tables:** `customer_returns`, `credit_notes`, `expiry_claims`, `expiry_claim_items`

**Done criteria:** Return se claim settlement tak poora flow track ho.

---

### Phase 17: Sales Orders & Order Booker App (2 hafte)

**Tasks**

- [ ] Sales order create (order booker mobile PWA se)
- [ ] Order → approval → invoice conversion
- [ ] **Stock reservation** (D7): approve par reserve, invoice par stock out, cancel/expire par release
- [ ] Order booker ko **available = on_hand − reserved** dikhe
- [ ] Offline order booking + sync
- [ ] Salesman-wise sales report

**Tables:** `sales_orders`, `sales_order_items`, `salesmen`, `stock_reservations`

**Done criteria:** Salesman field se order le, office mein ek click se invoice ban jaye, aur do salesmen ek hi stock do dafa na bech sakein.

---

### Phase 18: Routes, Dispatch & Recovery (1–2 hafte)

**Tasks**

- [ ] Routes/areas + din-wise customer assignment
- [ ] Dispatch: packing list, delivery challan, gate pass
- [ ] Delivery status (dispatched, delivered, returned)
- [ ] Recovery: salesman payment collection = `payments` (`collectedBy` = salesman) + allocation (D6)
- [ ] Cash handover report

**Tables:** `routes`, `route_customers`, `dispatches`, `dispatch_items`

**Done criteria:** Wholesaler roz ka dispatch aur recovery system se manage kare.

---

### Phase 19: Wholesale Reports (1 hafta)

**Tasks**

- [ ] Customer aging report (30/60/90+ din) — `payment_allocations` se (D6)
- [ ] Salesman / route-wise sales & recovery
- [ ] Scheme / bonus report
- [ ] Customer-wise & product-wise profit
- [ ] Outstanding receivables & payables summary
- [ ] Tax reports (sales tax, further tax, 236G/236H)

**Done criteria:** Wholesaler apne dues aur salesmen ki performance clearly dekh sake.

> **Milestone 2: Wholesale version live.**

---

## Stage E — Growth Features

### Phase 20: Multi-Branch & Stock Transfers (1–2 hafte)

- [ ] Branch-to-branch stock transfer (request → dispatch → receive) with `IN_TRANSIT` state (D8)
- [ ] Stock valuation mein in-transit stock shamil
- [ ] Consolidated reports (all branches)
- [ ] Central purchasing option

**Tables:** `stock_transfers`, `stock_transfer_items`

### Phase 21: Integrations (2 hafte)

- [ ] FBR POS production certification + live integration (current rules verify karke) (D4)
- [ ] SMS / WhatsApp: due reminders, refill reminders, invoice share
- [ ] Accounting export (Excel / accounting software)
- [ ] Hardware: cash drawer, label printer (barcode labels)

### Phase 22: Analytics & Advanced (ongoing)

- [ ] Demand forecasting / auto reorder suggestions
- [ ] Owner mobile app (reports on the go)
- [ ] Drug interaction warnings
- [ ] Online ordering / delivery for retail customers
- [ ] Public API for partners

---

## Timeline Summary

| Stage             | Phases | Approx. Time | Result                                |
| ----------------- | ------ | ------------ | ------------------------------------- |
| A. Foundation     | 0–3    | 4–6 hafte    | Setup, auth, tenancy, roles           |
| B. Core Inventory | 4–6    | 3–6 hafte    | Catalog, purchasing, stock            |
| C. Retail MVP     | 7–12   | 7–12 hafte   | **Retail live (Milestone 1)**         |
| D. Wholesale      | 13–19  | 8–11 hafte   | **Wholesale live (Milestone 2)**      |
| E. Growth         | 20–22  | Ongoing      | Multi-branch, integrations, analytics |

Team: 2–4 developers. Retail paid pilot tak roughly **4–6 mahine**, wholesale tak **7–9 mahine**.

> **Note:** Agar pehle customers wholesalers hain, to Stage C ke Phases 7–9 ki jagah Phases 13–15 pehle kar sakte hain. Foundation aur Core Inventory (Stage A, B) dono ke liye same hain.

---

## Suggested Folder Structure

```
pharmacy-saas/
├── apps/
│   ├── api/                    # NestJS backend
│   │   ├── prisma/             # schema.prisma, migrations/, seed.ts, RLS SQL
│   │   ├── uploads/            # private file storage (git mein nahi, public nahi)
│   │   └── src/
│   │       ├── modules/
│   │       │   ├── auth/
│   │       │   ├── tenants/
│   │       │   ├── branches/
│   │       │   ├── users-roles/
│   │       │   ├── catalog/
│   │       │   ├── tax/            # tax categories, tax rules
│   │       │   ├── suppliers/
│   │       │   ├── purchasing/
│   │       │   ├── inventory/
│   │       │   ├── sales/          # retail + wholesale
│   │       │   ├── customers/
│   │       │   ├── ledger/         # ledger entries, payments, allocations
│   │       │   ├── pricing/        # price lists, schemes
│   │       │   ├── orders/         # wholesale sales orders, reservations
│   │       │   ├── dispatch/
│   │       │   ├── sync/           # offline devices, sync API
│   │       │   ├── reports/
│   │       │   ├── billing/        # SaaS subscriptions
│   │       │   └── notifications/
│   │       ├── common/             # guards, interceptors, tenant context
│   │       │   ├── storage/        # StorageService (local disk → baad mein S3)
│   │       │   ├── jobs/           # JobService (simple → baad mein pg-boss/BullMQ)
│   │       │   └── sequences/      # DocumentSequenceService
│   │       └── prisma/             # PrismaService + tenant extension
│   └── web/                    # Next.js frontend (PWA)
│       └── src/
│           ├── app/                # routes
│           ├── features/           # same modules as backend
│           ├── components/         # shared UI
│           └── lib/                # api client, offline db, utils
├── packages/
│   ├── shared/                 # types, DTOs, zod schemas, money.ts
│   └── ui/                     # design system components
├── .env.example
├── pnpm-workspace.yaml
└── .github/workflows/
```

---

## Definition of Done (har feature ke liye)

- [ ] Code review ho chuka ho
- [ ] Unit + API tests pass hon
- [ ] Tenant isolation test pass ho
- [ ] Permissions check lage hon
- [ ] Audit log entries ban rahi hon (jahan zaroori ho)
- [ ] Saara paisa ka hisaab `money.ts` se ho, koi float nahi
- [ ] Koi `$queryRawUnsafe` / `$executeRawUnsafe` nahi
- [ ] Staging par deploy aur manually test ho
- [ ] Urdu/English labels check hon

---

## Review Issues ka Status

| #   | Issue                      | Resolve kahan hua                          |
| --- | -------------------------- | ------------------------------------------ |
| 1   | Money type                 | D1 + Golden rule 3 + Phase 1               |
| 2   | COGS / profit snapshot     | D2 + Golden rule 7 + Phase 7, 10           |
| 3   | Tax model                  | D3 + Golden rule 9 + Phase 0, 4, 7, 15, 19 |
| 4   | FBR integration            | D4 + Phase 0, 2, 7, 8, 21                  |
| 5   | Invoice numbering          | D5 + Golden rule 8 + Phase 3               |
| 6   | Payment allocation         | D6 + Phase 5, 8, 13, 18, 19                |
| 7   | Stock reservation          | D7 + Phase 17                              |
| 8   | In-transit stock           | D8 + Phase 6, 20                           |
| 9   | Offline conflict policy    | D9 + Phase 6, 9                            |
| 10  | Prisma + RLS traps         | D10 + Golden rules 1, 10 + Phase 1, 2, 11  |
| 11  | Prescription file security | D11 + Phase 8, 12                          |
| 12  | Opening balances           | D12 + Phase 11, 12                         |
