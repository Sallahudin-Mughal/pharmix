import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Module,
  Param,
  Query,
} from "@nestjs/common";
import { Prisma, type UserRole } from "@prisma/client";
import { toJsonSafe } from "@pharmix/shared";
import { z } from "zod";
import { RequirePermissions } from "../../common/auth/decorators";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { id, parse } from "../catalog/schema";
import { today } from "../inventory/stock";

const querySchema = z
  .object({
    kind: z.enum([
      "overview",
      "daily",
      "monthly",
      "profit",
      "tax",
      "purchases",
      "stock",
      "expiry",
      "dead",
      "low",
      "returns",
      "transactions",
    ]),
    from: z.string().date().optional(),
    to: z.string().date().optional(),
    user: id.optional(),
    days: z.coerce.number().int().min(1).max(3650).default(90),
  })
  .strict();
const managers: UserRole[] = ["OWNER", "MANAGER", "SUPER_ADMIN"];
const sql = Prisma.sql;
const day = 86400000;
type Row = Record<string, string | number | bigint | null>;

@Controller("reports/:branch")
@RequirePermissions("report.view")
class ReportsController {
  constructor(
    private readonly db: PrismaService,
    private readonly context: TenantContext,
  ) {}
  @Get()
  report(@Param("branch") branch: string, @Query() input: unknown) {
    const branchId = parse(id, branch);
    const { tenantId, userId, role } = this.context.require();
    const { kind, from, to, user, days } = parse(querySchema, input);
    const now = today();
    const overview = kind === "overview";
    const start = new Date((overview ? now : (from ?? now)) + "T00:00:00+05:00");
    const end = new Date((overview ? now : (to ?? now)) + "T00:00:00+05:00");
    if (end < start) throw new BadRequestException("End date must follow start date");
    if (overview) start.setTime(start.getTime() - 29 * day);
    end.setTime(end.getTime() + day);
    return this.db.withTenant(tenantId, async (tx) => {
      const allowed = await tx.branch.findFirst({
        where: {
          id: branchId,
          isActive: true,
          userAccess: managers.includes(role) ? undefined : { some: { userId } },
        },
        select: { tenant: { select: { businessType: true } } },
      });
      if (!allowed) throw new ForbiddenException("Branch unavailable");
      const run = (statement: Prisma.Sql) => tx.$queryRaw<Row[]>(statement);
      const scope = sql`tenant_id=${tenantId}::uuid AND branch_id=${branchId}::uuid`;
      const period = sql`created_at>=${start} AND created_at<${end}`;
      const cashier = user ? sql`AND cashier_id=${user}::uuid` : Prisma.empty;
      const stock = ["stock", "expiry", "dead", "low"].includes(kind);
      const users =
        overview || stock
          ? []
          : await run(sql`
SELECT id,full_name AS name FROM users WHERE tenant_id=${tenantId}::uuid AND id IN (
 SELECT cashier_id FROM sales WHERE ${scope}
 UNION SELECT actor_user_id FROM audit_logs WHERE tenant_id=${tenantId}::uuid
 AND action IN ('PURCHASE_RECEIVE','PURCHASE_RETURN') AND "after"->>'branchId'=${branchId}
) ORDER BY full_name,id`);
      const result = (rows: Row[]) => toJsonSafe({ rows, users });
      const date = sql`${now}::date`;
      const boxFactor = sql`CASE WHEN lower(trim(m.unit)) IN ('box','boxes') THEN 1 ELSE (
        SELECT min(mu.factor) FROM medicine_units mu WHERE mu.tenant_id=m.tenant_id
        AND mu.medicine_id=m.id AND lower(trim(mu.name)) IN ('box','boxes')
      ) END`;
      const lots = sql`WITH lots AS (SELECT * FROM stock_batches WHERE ${scope} AND quantity>0)`;
      const low = sql`${lots}, verified AS (
 SELECT b.medicine_id,b.quantity FROM lots b LEFT JOIN stock_movements sm ON sm.batch_id=b.id AND sm.tenant_id=b.tenant_id
 WHERE b.expiry>${date} GROUP BY b.id,b.medicine_id,b.quantity
 HAVING sum(CASE WHEN sm.to_branch_id=${branchId}::uuid THEN sm.quantity WHEN sm.from_branch_id=${branchId}::uuid THEN -sm.quantity ELSE 0 END)=b.quantity
)
SELECT concat_ws(' ',m.brand,m.strength,m.form) AS medicine,m.unit,${boxFactor} AS "boxFactor",coalesce(sum(v.quantity),0)::bigint AS available,coalesce(r.level,0) AS threshold
FROM medicines m LEFT JOIN verified v ON v.medicine_id=m.id
LEFT JOIN reorder_levels r ON r.medicine_id=m.id AND r.branch_id=${branchId}::uuid AND r.tenant_id=m.tenant_id
WHERE m.tenant_id=${tenantId}::uuid GROUP BY m.id,r.level HAVING coalesce(sum(v.quantity),0)<=coalesce(r.level,0)`;
      if (kind === "low") return result(await run(sql`${low} ORDER BY available,medicine`));
      if (stock) {
        const last =
          kind === "dead"
            ? sql`AND b.created_at<(${date}-${days}::int)::timestamp AT TIME ZONE 'Asia/Karachi'
 AND NOT EXISTS(SELECT 1 FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE i.tenant_id=b.tenant_id AND i.batch_id=b.id AND s.status <> 'VOID' AND i.created_at>=(${date}-${days}::int)::timestamp AT TIME ZONE 'Asia/Karachi')`
            : Prisma.empty;
        const expiry = kind === "expiry" ? sql`AND b.expiry<=${date}+${days}::int` : Prisma.empty;
        return result(
          await run(sql`${lots}
SELECT concat_ws(' ',m.brand,m.strength,m.form) AS medicine,b.batch_no AS batch,b.expiry::text AS expiry,b.expiry-${date} AS days,
 b.quantity AS units,m.unit,${boxFactor} AS "boxFactor",b.pack_size AS "packSize",b.pack_cost_paisa AS "packCostPaisa",
 round(b.quantity::numeric*b.pack_cost_paisa/b.pack_size)::bigint AS "valuePaisa"
FROM lots b JOIN medicines m ON m.id=b.medicine_id WHERE true ${last} ${expiry}
ORDER BY b.expiry,medicine,b.id`),
        );
      }
      if (kind === "purchases")
        return result(
          await run(sql`
WITH docs AS (
 SELECT id,created_at,number,supplier_id,total_paisa AS received,0::bigint AS returned,'PURCHASE_RECEIVE' AS action FROM grns WHERE ${scope} AND ${period} AND status <> 'VOID'
 UNION ALL SELECT r.id,r.created_at,g.number,g.supplier_id,0,r.amount_paisa,'PURCHASE_RETURN'
 FROM (SELECT * FROM purchase_returns WHERE ${scope} AND ${period}) r JOIN grns g ON g.id=r.grn_id
)
SELECT to_char(d.created_at AT TIME ZONE 'Asia/Karachi','YYYY-MM-DD') AS date,d.number AS receipt,s.name AS supplier,u.full_name AS staff,
 d.received AS "receivedPaisa",d.returned AS "returnedPaisa",d.received-d.returned AS "netPaisa"
FROM docs d JOIN suppliers s ON s.id=d.supplier_id LEFT JOIN audit_logs a ON a.tenant_id=${tenantId}::uuid AND a.entity_type='purchase' AND a.action=d.action AND a.entity_id=d.id::text
LEFT JOIN users u ON u.id=a.actor_user_id ${user ? sql`WHERE u.id=${user}::uuid` : Prisma.empty}
ORDER BY d.created_at DESC,d.id`),
        );

      // Returns are dated on posting. Reverse the original line amounts without
      // treating the invoice's whole-rupee rounding adjustment as trading profit.
      const docs = sql`WITH sold AS (SELECT * FROM sales WHERE ${scope} AND ${period} ${cashier} AND status <> 'VOID'),
credits AS (SELECT * FROM sale_returns WHERE ${scope} AND ${period} ${cashier})`;
      const summary = sql`${docs},
reversed AS (
 SELECT r.*,i.line_total_paisa,i.quantity-i.bonus_quantity AS original,
 (SELECT sum(x.quantity) FROM sale_returns x WHERE x.tenant_id=r.tenant_id AND x.sale_id=r.sale_id AND x.sale_item_id=r.sale_item_id AND (x.created_at,x.id)<=(r.created_at,r.id)) AS qty
 FROM credits r JOIN sale_items i ON i.id=r.sale_item_id
),
events AS (
 SELECT s.created_at,1 bills,s.total_paisa gross,0::bigint returned,s.tax_paisa tax,0::bigint reversed_tax,s.total_paisa-s.round_off_paisa AS lines,
 (SELECT sum(cost_total_paisa) FROM sale_items WHERE tenant_id=s.tenant_id AND sale_id=s.id) AS cost FROM sold s
 UNION ALL SELECT created_at,0,0,amount_paisa,0,tax_paisa,
 round(line_total_paisa::numeric*(qty-quantity)/original)-round(line_total_paisa::numeric*qty/original),-cost_total_paisa FROM reversed
)
SELECT to_char(created_at AT TIME ZONE 'Asia/Karachi',${kind === "monthly" ? "YYYY-MM" : "YYYY-MM-DD"}) AS period,
 sum(bills)::int AS bills,sum(gross)::bigint AS "grossPaisa",sum(returned)::bigint AS "returnedPaisa",
 sum(gross-returned)::bigint AS "netPaisa",sum(tax)::bigint AS "chargedPaisa",sum(reversed_tax)::bigint AS "reversedPaisa",
 sum(tax-reversed_tax)::bigint AS "taxPaisa",sum(lines-tax+reversed_tax)::bigint AS "revenuePaisa",
 sum(cost)::bigint AS "costPaisa",sum(lines-tax+reversed_tax-cost)::bigint AS "profitPaisa",
 sum(gross-returned-lines)::bigint AS "roundingPaisa"
FROM events GROUP BY 1 ORDER BY 1 DESC`;
      const transactions = sql`${docs}, entries AS (
 SELECT created_at,number,cashier_id,'Sale' AS type,total_paisa AS amount,id FROM sold
 UNION ALL SELECT created_at,number,cashier_id,'Return',-amount_paisa,id FROM credits)
SELECT to_char(e.created_at AT TIME ZONE 'Asia/Karachi','YYYY-MM-DD HH24:MI') AS date,e.number AS invoice,e.type,u.full_name AS staff,e.amount AS "amountPaisa"
FROM entries e LEFT JOIN users u ON u.id=e.cashier_id ORDER BY e.created_at DESC,e.id`;
      if (kind === "transactions") return result(await run(transactions));
      if (kind === "returns")
        return result(
          await run(sql`${docs}
SELECT to_char(r.created_at AT TIME ZONE 'Asia/Karachi','YYYY-MM-DD') AS date,r.number AS note,s.number AS invoice,i.label AS medicine,r.quantity AS units,${boxFactor} AS "boxFactor",r.amount_paisa AS "returnedPaisa",r.refund_paisa AS "refundPaisa",r.method
FROM credits r JOIN sales s ON s.id=r.sale_id JOIN sale_items i ON i.id=r.sale_item_id JOIN medicines m ON m.id=i.medicine_id ORDER BY r.created_at DESC,r.id`),
        );
      if (!overview) return result(await run(summary));
      const trend = await run(summary);
      const recent = await run(sql`${transactions} LIMIT 6`);
      const [balance] = await run(sql`
SELECT coalesce(sum(credit_paisa-debit_paisa) FILTER(WHERE party_type='SUPPLIER'),0)::bigint AS "payablePaisa",
coalesce(sum(debit_paisa-credit_paisa) FILTER(WHERE party_type='CUSTOMER'),0)::bigint AS "receivablePaisa"
FROM ledger_entries WHERE ${scope}`);
      const [alerts] = await run(sql`SELECT (SELECT count(*)::int FROM (${low}) l) AS low,
(SELECT count(*)::int FROM stock_batches WHERE ${scope} AND quantity>0 AND expiry>${date} AND expiry<=${date}+30) AS near`);
      const morning = new Date(end.getTime() - day);
      const top = await run(sql`${docs}, lines AS (
SELECT i.medicine_id,i.label,i.quantity FROM sold s JOIN sale_items i ON i.sale_id=s.id WHERE s.created_at>=${morning}
UNION ALL SELECT i.medicine_id,i.label,-r.quantity FROM credits r JOIN sale_items i ON i.id=r.sale_item_id WHERE r.created_at>=${morning})
SELECT max(l.label) AS medicine,sum(l.quantity)::bigint AS units,${boxFactor} AS "boxFactor"
FROM lines l JOIN medicines m ON m.id=l.medicine_id
GROUP BY m.id HAVING sum(l.quantity)>0
ORDER BY ${
        allowed.tenant.businessType === "WHOLESALE"
          ? sql`sum(l.quantity)::numeric/NULLIF(${boxFactor},0) DESC NULLS LAST`
          : sql`units DESC`
      }, medicine LIMIT 5`);
      const payments = await run(sql`${docs}, tender AS (
SELECT p.method,p.amount_paisa AS amount FROM sold s JOIN sale_payments p ON p.sale_id=s.id WHERE s.created_at>=${morning}
UNION ALL SELECT method,-refund_paisa FROM credits WHERE created_at>=${morning}
UNION ALL SELECT method,amount_paisa FROM payments WHERE ${scope} AND party_type='CUSTOMER' AND shift_id IS NOT NULL AND created_at>=${morning} AND created_at<${end})
SELECT method,sum(amount)::bigint AS "amountPaisa" FROM tender GROUP BY method`);
      const [returns] = await run(
        sql`${docs} SELECT count(*)::int AS notes,coalesce(sum(refund_paisa),0)::bigint AS "refundPaisa" FROM credits WHERE created_at>=${morning}`,
      );
      const pscope = sql`p.tenant_id=${tenantId}::uuid AND p.branch_id=${branchId}::uuid`;
      const chequesOut = await run(sql`
SELECT p.id,s.name AS party,p.amount_paisa AS "amountPaisa",p.cheque_date::text AS "chequeDate",
 p.cheque_encash_date::text AS "encashDate",p.cheque_cleared_at::text AS "clearedAt"
FROM payments p JOIN suppliers s ON s.id=p.party_id
WHERE ${pscope} AND p.party_type='SUPPLIER' AND p.method='Cheque'
ORDER BY (p.cheque_cleared_at IS NOT NULL), coalesce(p.cheque_encash_date,p.cheque_date,p.created_at::date) ASC, p.created_at DESC
LIMIT 8`);
      const chequesIn = await run(sql`
SELECT p.id,c.name AS party,p.amount_paisa AS "amountPaisa",p.cheque_date::text AS "chequeDate",
 p.cheque_encash_date::text AS "encashDate",p.cheque_cleared_at::text AS "clearedAt"
FROM payments p JOIN customers c ON c.id=p.party_id
WHERE ${pscope} AND p.party_type='CUSTOMER' AND p.method IN ('Cheque','CHEQUE')
ORDER BY (p.cheque_cleared_at IS NOT NULL), coalesce(p.cheque_encash_date,p.cheque_date,p.created_at::date) ASC, p.created_at DESC
LIMIT 8`);
      return toJsonSafe({
        today: now,
        trend,
        recent,
        top,
        payments,
        ...balance,
        ...alerts,
        ...returns,
        chequesOut,
        chequesIn,
      });
    });
  }
}
@Module({ controllers: [ReportsController] })
export class ReportsModule {}
