export interface StoredFile {
  /** Opaque, path-safe key. Never the user's filename. */
  key: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: Date;
}

export interface SaveFileInput {
  /** Server-issued IDs only. They link the private file to its protected database row. */
  prescription?: { tenantId: string; id: string };
  buffer: Buffer;
  originalName: string;
  /** Client-supplied type — only used as a hint, never trusted. */
  declaredMimeType?: string;
}

export class FileRejectedError extends Error {
  constructor(
    message: string,
    readonly reason: "TOO_LARGE" | "UNSUPPORTED_TYPE" | "EMPTY" | "INVALID_KEY",
  ) {
    super(message);
    this.name = "FileRejectedError";
  }
}

/**
 * Every upload goes through this interface (D11).
 * Phase 8 adds prescription images; Phase 21 may swap in S3 without touching
 * a single caller.
 */
export abstract class StorageService {
  abstract save(input: SaveFileInput): Promise<StoredFile>;
  abstract read(key: string): Promise<Buffer>;
  abstract remove(key: string): Promise<void>;
  abstract exists(key: string): Promise<boolean>;
}
