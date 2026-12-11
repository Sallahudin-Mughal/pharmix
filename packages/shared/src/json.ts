/**
 * JSON boundary for money.
 *
 * Prisma hands us `bigint` paisa (Golden rule 3). `JSON.stringify` throws on
 * BigInt, so every API response passes through `toJsonSafe()` first.
 *
 * We deliberately send paisa as a **number**, not a string: up to
 * 9_007_199_254_740_991 paisa (~Rs 90 trillion) every integer is exact in
 * IEEE-754, which is far beyond any pharmacy's lifetime turnover.
 */

/** Largest paisa value that survives a round-trip through a JS number. */
export const MAX_SAFE_PAISA = BigInt(Number.MAX_SAFE_INTEGER);

export class UnsafePaisaError extends RangeError {
  constructor(value: bigint) {
    super(
      `Paisa value ${value.toString()} exceeds Number.MAX_SAFE_INTEGER and cannot be sent as JSON. ` +
        "Send it as a string field instead.",
    );
    this.name = "UnsafePaisaError";
  }
}

/**
 * Recursively convert `bigint` to `number` for JSON responses.
 * Dates, buffers, typed arrays and class instances are returned untouched so
 * their own `toJSON` / serialisation still applies.
 */
export function toJsonSafe(value: unknown): unknown {
  if (typeof value === "bigint") {
    if (value > MAX_SAFE_PAISA || value < -MAX_SAFE_PAISA) {
      throw new UnsafePaisaError(value);
    }
    return Number(value);
  }

  if (Array.isArray(value)) {
    return value.map(toJsonSafe);
  }

  if (value !== null && typeof value === "object") {
    if (value instanceof Date || ArrayBuffer.isView(value)) {
      return value;
    }

    const record = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(record)) {
      result[key] = toJsonSafe(record[key]);
    }
    return result;
  }

  return value;
}
