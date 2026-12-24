"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fromPaisa, type WholesaleInvoiceDocument } from "@pharmix/shared";
import { Button } from "@/components/ui/button";
import { PrinterIcon } from "@/components/ui/icons";
import { selectStyle } from "../catalog/data";

type PaperSize = "A4" | "thermal";

const thermalStyles = `
body { width: 72mm; margin: 0 auto; padding: 2mm 0; font-size: 8pt; }
@media screen { body { width: 72mm; max-width: 96%; padding: 3mm 0; } }
header { padding: 2mm; }
header h1 { font-size: 11pt; }
.meta, .total-grid, .warranty { grid-template-columns: 1fr; gap: 2mm; }
h2 { font-size: 11pt; }
table, tbody { display: block; }
colgroup, thead, tbody td:first-child { display: none; }
tbody tr { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px dashed #555; padding: 1mm 0; }
tbody th, tbody td { border: 0; padding: .5mm; text-align: left; }
tbody th { grid-column: 1 / -1; font-weight: 700; }
tbody td[data-label]::before { content: attr(data-label); display: block; font-size: 7pt; font-weight: 700; }
`;

const invoiceFrame = (size: PaperSize) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Wholesale invoice</title>
<style>
${
  size === "A4"
    ? `@page {
  size: A4 portrait;
  margin: 12mm;
  @top-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Arial,sans-serif; }
}`
    : "@page { size: auto; margin: 0; }"
}
* { box-sizing: border-box; }
body { margin: 0; color: #111; font: 9pt/1.35 Arial,sans-serif; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
@media screen { body { width: 186mm; margin: 0 auto; padding: 6mm; } }
h1, h2, h3, p, dl, dd { margin: 0; }
header { text-align: center; background: #172235; color: #fff; padding: 3mm; print-color-adjust: exact; -webkit-print-color-adjust: exact; break-inside: avoid; }
header h1 { font-size: 15pt; line-height: 1.15; text-decoration: underline; }
.seller-info { margin-top: 1mm; }
.meta { display: grid; grid-template-columns: 1fr 65mm; gap: 6mm; padding: 2mm 0 4mm; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: .5mm 2mm; }
dt { font-weight: 700; }
dd { min-width: 0; white-space: pre-wrap; }
h2 { text-align: center; font: bold 14pt/1.1 Georgia,serif; margin: 1mm 0; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; }
th, td { border: .25mm solid #555; padding: 1.05mm 1.2mm; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
tbody th { font-weight: 400; }
thead { display: table-header-group; }
tr, .totals, .warranty { break-inside: avoid; }
.number { text-align: right; }
.center { text-align: center; }
.total-grid { display: grid; grid-template-columns: 1fr 61mm; gap: 4mm; padding-top: 1.5mm; }
.words { margin-top: 1mm; }
.totals dd { text-align: right; padding-bottom: .3mm; border-bottom: 1px solid #777; }
.warranty { margin-top: 4mm; border-top: .25mm solid #777; padding-top: 1.5mm; display: grid; grid-template-columns: 1fr 38mm; gap: 5mm; }
.warranty h3 { font-size: 10pt; }
.terms { margin-top: 1mm; white-space: pre-wrap; }
.signature { align-self: end; text-align: center; font-weight: 700; text-transform: uppercase; }
.draft { font-size: 8pt; text-align: right; margin-bottom: 1mm; }
small { display: block; font-size: 8pt; }
${size === "thermal" ? thermalStyles : ""}
</style></head><body></body></html>`;

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Karachi",
});
const smallNumbers = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function belowThousand(value: number): string {
  if (value < 20) return smallNumbers[value]!;
  if (value < 100) {
    return tens[Math.floor(value / 10)] + (value % 10 ? " " + smallNumbers[value % 10] : "");
  }
  return (
    smallNumbers[Math.floor(value / 100)] +
    " hundred" +
    (value % 100 ? " " + belowThousand(value % 100) : "")
  );
}

function amountInWords(paisa: number): string {
  const total = BigInt(paisa);
  let rupees = total / 100n;
  const parts: string[] = [];
  for (const [factor, name] of [
    [100000000000n, "kharab"],
    [1000000000n, "arab"],
    [10000000n, "crore"],
    [100000n, "lakh"],
    [1000n, "thousand"],
  ] as const) {
    if (rupees < factor) continue;
    parts.push(`${belowThousand(Number(rupees / factor))} ${name}`);
    rupees %= factor;
  }
  if (rupees || !parts.length) parts.push(belowThousand(Number(rupees)));
  const coins = total % 100n;
  return `Rupees ${parts.join(" ")}${coins ? ` and ${belowThousand(Number(coins))} paisa` : ""} only`;
}

const amount = (value: number | bigint | null) => (value === null ? "—" : fromPaisa(BigInt(value)));

export function WholesaleInvoicePaper({
  invoice,
  showPrintOptions = true,
}: {
  invoice: WholesaleInvoiceDocument;
  showPrintOptions?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [body, setBody] = useState<HTMLElement>();
  const [size, setSize] = useState<PaperSize>("A4");
  const { details, seller, totalPaisa, previousBalancePaisa, paidAtIssuePaisa } = invoice;
  const hasWarranty = invoice.lines.some((line) => line.warranty);
  const coversAllItems = hasWarranty && invoice.lines.every((line) => line.warranty);
  const payable =
    previousBalancePaisa === null
      ? null
      : BigInt(totalPaisa) + BigInt(previousBalancePaisa) - BigInt(paidAtIssuePaisa ?? 0);

  return (
    <>
      {showPrintOptions && (
        <section
          className="flex flex-wrap items-end justify-between gap-3"
          aria-label="Invoice print options"
        >
          <label className="text-small font-semibold">
            Paper size
            <select
              className={selectStyle}
              value={size}
              onChange={(event) => {
                setBody(undefined);
                setSize(event.target.value === "thermal" ? "thermal" : "A4");
              }}
            >
              <option value="A4">A4</option>
              <option value="thermal">Thermal (80 mm)</option>
            </select>
          </label>
          {invoice.number && (
            <Button
              leadingIcon={<PrinterIcon />}
              disabled={!body}
              onClick={() => frame.current?.contentWindow?.print()}
            >
              Print / Save PDF
            </Button>
          )}
        </section>
      )}
      <iframe
        ref={frame}
        className="h-[clamp(24rem,68vh,52rem)] w-full rounded-lg border border-line-soft bg-white"
        title="Wholesale invoice print preview"
        srcDoc={invoiceFrame(size)}
        onLoad={() => setBody(frame.current?.contentDocument?.body)}
      />
      {body &&
        createPortal(
          <article aria-label="Wholesale invoice">
            {!invoice.number && <p className="draft">Draft preview</p>}
            <header>
              <h1>{seller.name.toUpperCase()}</h1>
              {seller.address && <p className="seller-info">{seller.address}</p>}
              {(details.sellerLicence || seller.phone) && (
                <p>
                  {[
                    details.sellerLicence && `Licence # ${details.sellerLicence}`,
                    seller.phone && `Contact Number ${seller.phone}`,
                  ]
                    .filter(Boolean)
                    .join("  |  ")}
                </p>
              )}
            </header>
            <section className="meta" aria-label="Invoice details">
              <dl>
                <dt>Customer</dt>
                <dd>{invoice.customerName.toUpperCase()}</dd>
                <dt>Address</dt>
                <dd>{details.customerAddress || "—"}</dd>
                <dt>Remarks</dt>
                <dd>{details.remarks || "—"}</dd>
              </dl>
              <dl>
                <dt>Invoice No.</dt>
                <dd>{invoice.number ?? "Draft"}</dd>
                <dt>Invoice Date</dt>
                <dd>{dateFormat.format(new Date(invoice.issuedAt)).toUpperCase()}</dd>
                <dt>User ID</dt>
                <dd>{invoice.issuedBy}</dd>
              </dl>
            </section>
            <h2>INVOICE</h2>
            <table aria-label="Invoice items">
              <colgroup>
                {["5%", "30%", "11%", "10%", "12%", "10%", "10%", "12%"].map((width, index) => (
                  <col key={index} style={{ width }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {[
                    "Sr No",
                    "Product Description",
                    "Pack",
                    "Qty",
                    "Batch #",
                    "Rate",
                    "Discount",
                    "Net Value",
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {invoice.lines.map((line, index) => {
                  const wholePacks = Math.floor(line.paidUnits / line.factor);
                  const remainingUnits = line.paidUnits % line.factor;
                  return (
                    <tr key={index}>
                      <td className="center">{index + 1}</td>
                      <th scope="row">
                        {line.label.toUpperCase()}{" "}
                        {!coversAllItems && line.warranty && (
                          <strong aria-label="Warranty">[W]</strong>
                        )}
                      </th>
                      <td className="center" data-label="Pack">
                        {line.unit}
                      </td>
                      <td className="number" data-label="Qty">
                        {wholePacks}
                        {remainingUnits > 0 && (
                          <small>
                            +{remainingUnits}/{line.factor} pack
                          </small>
                        )}
                        {line.bonusUnits > 0 && (
                          <small>
                            +
                            {line.bonusUnits % line.factor === 0
                              ? line.bonusUnits / line.factor
                              : `${line.bonusUnits}/${line.factor}`}{" "}
                            bonus packs
                          </small>
                        )}
                      </td>
                      <td className="center" data-label="Batch">
                        {line.batchNo}
                      </td>
                      <td className="number" data-label="Rate">
                        {amount(line.packRatePaisa)}
                      </td>
                      <td className="number" data-label="Discount">
                        {amount(line.discountPaisa)}
                      </td>
                      <td className="number" data-label="Net value">
                        {amount(line.totalPaisa)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <section className="total-grid" aria-label="Invoice totals">
              <section>
                <p>Total Items: {invoice.itemCount}</p>
                <p className="words">{amountInWords(totalPaisa)}</p>
              </section>
              <dl className="totals">
                <dt>Invoice Total</dt>
                <dd>{amount(totalPaisa)}</dd>
                <dt>Prv Balance</dt>
                <dd>{amount(previousBalancePaisa)}</dd>
                {Boolean(paidAtIssuePaisa) && (
                  <>
                    <dt>Paid</dt>
                    <dd>{amount(paidAtIssuePaisa)}</dd>
                  </>
                )}
                <dt>Net Payable</dt>
                <dd>
                  <strong>{amount(payable)}</strong>
                </dd>
              </dl>
            </section>
            {hasWarranty && (
              <section className="warranty">
                <section>
                  <h3>WARRANTY</h3>
                  <p>
                    {coversAllItems
                      ? "Warranty applies to all products on this invoice."
                      : "Warranty applies to the products marked [W] on this invoice."}
                  </p>
                  {details.warrantyTerms && <p className="terms">{details.warrantyTerms}</p>}
                </section>
                <p className="signature">{seller.name}</p>
              </section>
            )}
          </article>,
          body,
        )}
    </>
  );
}
