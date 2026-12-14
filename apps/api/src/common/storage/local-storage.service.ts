import { Injectable } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat, writeFile, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import {
  FileRejectedError,
  StorageService,
  type SaveFileInput,
  type StoredFile,
} from "./storage.service";

/** File signatures we accept. The extension is derived from this, never the name. */
const SIGNATURES: Array<{ mime: string; ext: string; test: (b: Buffer) => boolean }> = [
  { mime: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: "image/png",
    ext: "png",
    test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  },
  {
    mime: "application/pdf",
    ext: "pdf",
    test: (b) => b.subarray(0, 4).toString("latin1") === "%PDF",
  },
  {
    mime: "image/webp",
    ext: "webp",
    test: (b) =>
      b.subarray(0, 4).toString("latin1") === "RIFF" &&
      b.subarray(8, 12).toString("latin1") === "WEBP",
  },
];

@Injectable()
export class LocalStorageService extends StorageService {
  private readonly root: string;
  private readonly maxBytes: number;

  constructor(options: { rootDir: string; maxBytes: number }) {
    super();
    this.root = resolve(options.rootDir);
    this.maxBytes = options.maxBytes;
  }

  async save({
    buffer,
    originalName,
    declaredMimeType,
    prescription,
  }: SaveFileInput): Promise<StoredFile> {
    if (buffer.length === 0) {
      throw new FileRejectedError("File is empty", "EMPTY");
    }
    if (buffer.length > this.maxBytes) {
      throw new FileRejectedError(
        `File is larger than ${Math.floor(this.maxBytes / 1024 / 1024)} MB`,
        "TOO_LARGE",
      );
    }

    const signature = SIGNATURES.find((candidate) => candidate.test(buffer));
    if (!signature) {
      throw new FileRejectedError(
        `Unsupported file type${declaredMimeType ? ` (${declaredMimeType})` : ""}. Allowed: JPEG, PNG, WebP, PDF.`,
        "UNSUPPORTED_TYPE",
      );
    }

    const now = new Date();
    if (
      prescription &&
      (!/^[a-f0-9-]{36}$/i.test(prescription.tenantId) || !/^[a-f0-9-]{36}$/i.test(prescription.id))
    ) {
      throw new FileRejectedError("Invalid prescription key", "INVALID_KEY");
    }
    const key = prescription
      ? `prescriptions/${prescription.tenantId}/${prescription.id}.${signature.ext}`
      : [
          String(now.getUTCFullYear()),
          String(now.getUTCMonth() + 1).padStart(2, "0"),
          `${randomUUID()}.${signature.ext}`,
        ].join("/");

    const absolute = this.absolutePath(key);
    await mkdir(dirname(absolute), { recursive: true, mode: 0o700 });

    // Write then rename: a crash mid-write never leaves a half file under a
    // valid key.
    const temporary = `${absolute}.part`;
    await writeFile(temporary, buffer, { mode: 0o600 });
    await rename(temporary, absolute);

    return {
      key,
      originalName,
      mimeType: signature.mime,
      sizeBytes: buffer.length,
      sha256: createHash("sha256").update(buffer).digest("hex"),
      createdAt: now,
    };
  }

  async read(key: string): Promise<Buffer> {
    return readFile(this.absolutePath(key));
  }

  async remove(key: string): Promise<void> {
    await rm(this.absolutePath(key), { force: true });
  }

  async exists(key: string): Promise<boolean> {
    try {
      const info = await stat(this.absolutePath(key));
      return info.isFile();
    } catch {
      return false;
    }
  }

  /** Rejects absolute keys and any key that escapes the upload root. */
  private absolutePath(key: string): string {
    if (isAbsolute(key)) {
      throw new FileRejectedError("Invalid file key", "INVALID_KEY");
    }

    const absolute = resolve(join(this.root, key));
    const relation = relative(this.root, absolute);

    if (relation === "" || relation.startsWith("..") || isAbsolute(relation)) {
      throw new FileRejectedError("Invalid file key", "INVALID_KEY");
    }

    return absolute;
  }
}
