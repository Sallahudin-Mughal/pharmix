import { formatPKR, wholesaleBoxFactor } from "@pharmix/shared";
import { day, type Order, type Supplier } from "./types";

export async function orderPdf(
  order: Order,
  supplier: Supplier,
  pharmacy: string,
  wholesale = false,
) {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const canvas = document.createElement("canvas");
  canvas.width = 1190;
  canvas.height = 1684;
  const ctx = canvas.getContext("2d")!;
  function text(value: string, x: number, y: number, width: number, bold = false) {
    ctx.fillStyle = "#172535";
    ctx.font = bold ? "bold 28px Arial" : "24px Arial";
    ctx.fillText(value, x, y, width);
  }
  const lines = order.purchaseOrderItemRows;
  let total = 0n;
  for (let i = 0; i < lines.length; i += 15) {
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1190, 1684);
    text(pharmacy, 70, 100, 1000, true);
    text("Purchase order   " + order.number + "   /   FY " + order.fiscalYear, 70, 170, 1040, true);
    text(
      day(order.createdAt) + "     To: " + supplier.name + "    " + supplier.contact,
      70,
      230,
      1040,
    );
    text(
      "NTN " +
        (supplier.ntn || "—") +
        "     STRN " +
        (supplier.strn || "—") +
        "     Terms: " +
        supplier.termsDays +
        " days",
      70,
      285,
      1040,
    );
    text("Medicine", 70, 380, 400, true);
    text(wholesale ? "Boxes / cartons" : "Packs × size", 500, 380, 180, true);
    text("Pack cost", 700, 380, 175, true);
    text("Amount", 910, 380, 200, true);
    lines.slice(i, i + 15).forEach((line, j) => {
      const y = 450 + j * 66;
      const cost = BigInt(line.packCostPaisa),
        amount = cost * BigInt(line.packs);
      total += amount;
      text(line.label, 70, y, 410);
      const boxFactor = wholesaleBoxFactor(line.medicine?.unit, line.medicine?.units);
      const packs = !wholesale
        ? line.packs + " × " + line.packSize
        : !boxFactor || line.packSize % boxFactor
          ? "Legacy pack"
          : line.packSize === boxFactor
            ? `${line.packs} boxes`
            : `${line.packs} cartons × ${line.packSize / boxFactor} boxes`;
      text(packs, 500, y, 180);
      text(formatPKR(cost), 700, y, 180);
      text(formatPKR(amount), 910, y, 215);
    });
    if (i + 15 >= lines.length) text("Total   " + formatPKR(total), 700, 1500, 420, true);
    text("Page " + (i / 15 + 1) + " of " + Math.ceil(lines.length / 15), 70, 1600, 500);
    const image = await pdf.embedPng(canvas.toDataURL());
    pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  }
  return new File([new Uint8Array(await pdf.save())], order.number + ".pdf", {
    type: "application/pdf",
  });
}
