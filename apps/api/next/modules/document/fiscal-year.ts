/**
 * D5: fiscal year runs July–June and is written like `2026-27`.
 *
 * Document numbers are keyed by this label, so a sequence restarts every
 * fiscal year without touching last year's numbers.
 */
export function fiscalYearFor(date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth(); // 0 = January
  const startYear = month >= 6 ? year : year - 1;
  const endYear = String((startYear + 1) % 100).padStart(2, "0");
  return `${startYear}-${endYear}`;
}

export function formatDocumentNumber(prefix: string, nextNo: number, padding: number): string {
  return `${prefix}-${String(nextNo).padStart(Math.max(1, padding), "0")}`;
}
