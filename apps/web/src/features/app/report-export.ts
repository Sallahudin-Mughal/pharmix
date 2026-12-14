type Cell = string | number;
const xml = (value: string) =>
  Array.from(value)
    .filter((ch) => ch.charCodeAt(0) >= 32 || "\n\r\t".includes(ch))
    .join("")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
export async function workbook(
  title: string,
  subtitle: string,
  headers: string[],
  rows: Cell[][],
  cash: boolean[],
) {
  const { zipSync, strToU8 } = await import("fflate");
  const ns = "http://schemas.openxmlformats.org/";
  const main = ns + "spreadsheetml/2006/main";
  const rel = ns + "officeDocument/2006/relationships";
  const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const link = (target: string, type: string) =>
    `<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;
  const data = [[title], [subtitle], headers, ...rows]
    .map(
      (line, i) =>
        `<row r="${i + 1}">${line
          .map((v, j) => {
            const ref = String.fromCharCode(65 + j) + (i + 1);
            return typeof v === "number"
              ? `<c r="${ref}"><v>${cash[j] ? v.toFixed(2) : v}</v></c>`
              : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
          })
          .join("")}</row>`,
    )
    .join("");
  const sheet = `<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${headers.length}" width="24" customWidth="1"/></cols><sheetData>${data}</sheetData><mergeCells count="2"><mergeCell ref="A1:${String.fromCharCode(64 + headers.length)}1"/><mergeCell ref="A2:${String.fromCharCode(64 + headers.length)}2"/></mergeCells></worksheet>`;
  return zipSync({
    "[Content_Types].xml": strToU8(
      `<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${mime}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${mime}worksheet+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(link("xl/workbook.xml", "officeDocument")),
    "xl/workbook.xml": strToU8(
      `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(link("worksheets/sheet1.xml", "worksheet")),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
  });
}
async function pdfReport(
  title: string,
  subtitle: string,
  headers: string[],
  rows: Cell[][],
  cash: boolean[],
) {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const canvas = document.createElement("canvas");
  canvas.width = 1684;
  canvas.height = 1190;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("PDF rendering unavailable");
  const w = 1584 / headers.length;
  let y = 0;
  function header() {
    if (!ctx) return;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1684, 1190);
    ctx.fillStyle = "#19264a";
    ctx.font = "bold 36px Arial";
    ctx.fillText(title, 50, 68);
    ctx.font = "21px Arial";
    ctx.fillText(subtitle, 50, 112, 1580);
    ctx.fillStyle = "#eff1ff";
    ctx.fillRect(50, 144, 1584, 54);
    ctx.fillStyle = "#303b78";
    ctx.font = "bold 20px Arial";
    headers.forEach((h, i) => ctx.fillText(h, 60 + i * w, 178, w - 20));
    y = 204;
  }
  async function flush() {
    if (!ctx) return;
    ctx.fillStyle = "#566078";
    ctx.font = "18px Arial";
    ctx.fillText("Page " + (doc.getPageCount() + 1), 50, 1150);
    const image = await doc.embedJpg(canvas.toDataURL("image/jpeg", 0.94));
    doc.addPage([842, 595]).drawImage(image, { x: 0, y: 0, width: 842, height: 595 });
  }
  header();
  for (const row of rows) {
    ctx.font = "19px Arial";
    const lines = row.map((v, j) => {
      if (typeof v === "number") return [cash[j] ? v.toFixed(2) : String(v)];
      const parts = [""];
      for (const ch of v) {
        if (ctx.measureText(parts[parts.length - 1] + ch).width > w - 22) parts.push("");
        parts[parts.length - 1] += ch;
      }
      return parts;
    });
    const height = 20 + Math.max(...lines.map((a) => a.length)) * 24;
    if (y + height > 1110) {
      await flush();
      header();
    }
    ctx.font = "19px Arial";
    ctx.fillStyle = "#152038";
    lines.forEach((cell, i) =>
      cell.forEach((v, k) => ctx.fillText(v, 60 + i * w, y + 27 + k * 24, w - 20)),
    );
    y += height;
    ctx.fillStyle = "#e1e4eb";
    ctx.fillRect(50, y, 1584, 1);
  }
  await flush();
  return doc.save();
}
export async function saveReport(
  type: "xlsx" | "pdf",
  title: string,
  subtitle: string,
  headers: string[],
  rows: Cell[][],
  cash: boolean[],
) {
  const bytes = await (type === "pdf" ? pdfReport : workbook)(title, subtitle, headers, rows, cash);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], {
      type:
        type === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  link.download = title + "." + type;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
