/**
 * Branch short codes: like `LHR1`, `KHI2`, `MAIN`.
 *
 * The code appears in every document number, so it is uppercase, 2–8
 * characters, starts with a letter, and may not contain separators.
 */
export const BRANCH_CODE_PATTERN = /^[A-Z][A-Z0-9]{1,7}$/;

export function normalizeBranchCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}
