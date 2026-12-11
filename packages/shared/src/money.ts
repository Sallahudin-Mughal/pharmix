/**
 * Money in Pharmix is always an integer number of paisa (`bigint`).
 * Rs 1,234.50 -> 123450n
 *
 * Golden rule 3: never use floats for money. This file is the only place
 * where rupee <-> paisa conversion and rounding may happen.
 */

export type Paisa = bigint;

export const PAISA_PER_RUPEE = 100n;
export const BPS_PER_UNIT = 10_000n; // 1 bps = 0.01 %

/** Round half away from zero (commercial rounding). */
export function roundHalfUpDivide(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) {
    throw new Error("Division by zero");
  }

  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;

  const quotient = n / d;
  const remainder = n % d;
  const rounded = remainder * 2n >= d ? quotient + 1n : quotient;

  return negative ? -rounded : rounded;
}

/**
 * Convert a rupee amount to paisa.
 * Accepts strings (preferred) and numbers with at most two decimals.
 * Rejects anything that would silently lose precision.
 */
export function toPaisa(value: string | number): Paisa {
  const raw = String(value).trim();

  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error(`Invalid rupee amount: "${raw}" (max 2 decimal places)`);
  }

  const negative = raw.startsWith("-");
  const [whole, fraction = ""] = raw.replace("-", "").split(".");

  const paisa = BigInt(whole) * PAISA_PER_RUPEE + BigInt(fraction.padEnd(2, "0"));

  return negative ? -paisa : paisa;
}

/** Convert paisa back to an exact decimal string: 123450n -> "1234.50". */
export function fromPaisa(paisa: Paisa): string {
  const negative = paisa < 0n;
  const abs = negative ? -paisa : paisa;

  const whole = abs / PAISA_PER_RUPEE;
  const fraction = (abs % PAISA_PER_RUPEE).toString().padStart(2, "0");

  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

/** Human display: "Rs 1,234.50". */
export function formatPKR(paisa: Paisa, options: { symbol?: boolean } = {}): string {
  const negative = paisa < 0n;
  const abs = negative ? -paisa : paisa;

  const whole = (abs / PAISA_PER_RUPEE).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (abs % PAISA_PER_RUPEE).toString().padStart(2, "0");
  const symbol = options.symbol === false ? "" : "Rs ";

  return `${negative ? "-" : ""}${symbol}${whole}.${fraction}`;
}

/** Percentage in basis points: 17 % -> 1700 bps. */
export function percentOf(amount: Paisa, rateBps: number | bigint): Paisa {
  return roundHalfUpDivide(amount * BigInt(rateBps), BPS_PER_UNIT);
}

/**
 * Add tax to a tax-exclusive base.
 * 1,000.00 at 18 % -> base 100000n, tax 18000n, total 118000n
 */
export function addTaxExclusive(
  base: Paisa,
  rateBps: number | bigint,
): { base: Paisa; tax: Paisa; total: Paisa } {
  const tax = percentOf(base, rateBps);
  return { base, tax, total: base + tax };
}

/**
 * Split a tax-inclusive total into base + tax (retail MRP is usually inclusive).
 * 1,180.00 at 18 % -> base 100000n, tax 18000n
 */
export function extractTaxInclusive(
  total: Paisa,
  rateBps: number | bigint,
): { base: Paisa; tax: Paisa } {
  const rate = BigInt(rateBps);
  const tax = roundHalfUpDivide(total * rate, BPS_PER_UNIT + rate);

  return { base: total - tax, tax };
}

/**
 * Allocate an amount across weights without losing or inventing paisa
 * (largest-remainder method). Used for bill-level discounts and payment splits.
 *
 * allocate(100n, [1n, 1n, 1n]) -> [34n, 33n, 33n]
 */
export function allocate(total: Paisa, weights: readonly Paisa[]): Paisa[] {
  if (weights.length === 0) {
    return [];
  }

  const sign = total < 0n ? -1n : 1n;
  const absTotal = total < 0n ? -total : total;
  const absWeights = weights.map((weight) => (weight < 0n ? -weight : weight));
  const weightSum = absWeights.reduce((sum, weight) => sum + weight, 0n);

  if (weightSum === 0n) {
    const base = absTotal / BigInt(weights.length);
    const remainder = absTotal - base * BigInt(weights.length);

    return weights.map((_, index) => {
      const extra = BigInt(index) < remainder ? 1n : 0n;
      return sign * (base + extra);
    });
  }

  const numerators = absWeights.map((weight) => absTotal * weight);
  const parts = numerators.map((numerator) => numerator / weightSum);

  let remainder = absTotal - parts.reduce((sum, part) => sum + part, 0n);

  const byRemainder = numerators
    .map((numerator, index) => ({ index, remainder: numerator % weightSum }))
    .sort((a, b) => {
      if (a.remainder === b.remainder) return a.index - b.index;
      return a.remainder > b.remainder ? -1 : 1;
    });

  for (const item of byRemainder) {
    if (remainder === 0n) break;
    parts[item.index] += 1n;
    remainder -= 1n;
  }

  return parts.map((part) => sign * part);
}

/** Sum helper with an explicit empty value (BigInt has no +0 literal issue). */
export function sumPaisa(values: readonly Paisa[]): Paisa {
  return values.reduce((sum, value) => sum + value, 0n);
}
