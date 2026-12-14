import { formatPKR } from "@pharmix/shared";
import type { Statement } from "./types";

const money = (value: number) => formatPKR(BigInt(value));

/** Renders a customer ledger statement on a single A4 canvas per 24 rows. */
export async function statementPdf(statement: Statement, pharmacy: string) {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const canvas = document.createElement("canvas");
  canvas.width = 1190;
  canvas.height = 1684;
  const ctx = canvas.getContext("2d")!;

  function text(value: string, x: number, y: number, width: number, bold = false) {
    ctx.fillStyle = "#172535";
    ctx.font = bold ? "bold 27px Arial" : "23px Arial";
    ctx.fillText(value, x, y, width);
  }

  const rows = statement.rows;
  const perPage = 24;
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const period =
    statement.from || statement.to
      ? (statement.from ?? "Start") + " to " + (statement.to ?? "Today")
      : "All entries";

  for (let page = 0; page < pages; page++) {
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1190, 1684);
    text(pharmacy, 70, 95, 1040, true);
    text("Customer statement", 70, 150, 700, true);
    text(period, 800, 150, 320);
    text(statement.customer.name, 70, 215, 700, true);
    text(
      "Phone " +
        (statement.customer.phone || "—") +
        "    NTN " +
        (statement.customer.ntn || "—") +
        "    Licence " +
        (statement.customer.licenseNo || "—"),
      70,
      262,
      1040,
    );
    text("Opening balance", 70, 320, 260, true);
    text(money(statement.openingPaisa), 340, 320, 300);
    text("Closing balance", 700, 320, 230, true);
    text(money(statement.closingPaisa), 950, 320, 220);

    text("Date", 70, 405, 150, true);
    text("Reference", 230, 405, 380, true);
    text("Debit", 640, 405, 160, true);
    text("Credit", 810, 405, 160, true);
    text("Balance", 980, 405, 180, true);
    ctx.strokeStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.moveTo(70, 420);
    ctx.lineTo(1150, 420);
    ctx.stroke();

    rows.slice(page * perPage, page * perPage + perPage).forEach((row, index) => {
      const y = 465 + index * 46;
      text(row.date.slice(0, 10), 70, y, 150);
      text(row.reference ?? row.type, 230, y, 380);
      text(row.debitPaisa ? money(row.debitPaisa) : "—", 640, y, 155);
      text(row.creditPaisa ? money(row.creditPaisa) : "—", 810, y, 155);
      text(money(row.balancePaisa), 980, y, 170);
    });

    if (!rows.length) text("No ledger entries in this period.", 70, 470, 900);
    text("Page " + (page + 1) + " of " + pages, 70, 1600, 500);
    const image = await pdf.embedPng(canvas.toDataURL());
    pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  }

  return new File(
    [new Uint8Array(await pdf.save())],
    "statement-" + statement.customer.name + ".pdf",
    {
      type: "application/pdf",
    },
  );
}
