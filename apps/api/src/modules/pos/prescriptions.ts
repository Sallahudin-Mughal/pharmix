import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { resolve } from "node:path";
import { mkdir, cp } from "node:fs/promises";
import { StorageService } from "../../common/storage/storage.service";
import sharp from "sharp";
export type Upload = { mimetype: string; buffer: Buffer };
export const maxBytes = 5 * 1024 * 1024;

@Injectable()
export class PrescriptionFiles implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private readonly root: string;
  private readonly backup: string;
  constructor(
    private config: ConfigService,
    private storage: StorageService,
  ) {
    this.root = resolve(config.get<string>("UPLOAD_DIR") ?? "./uploads", "prescriptions");
    this.backup = resolve(
      config.get<string>("UPLOAD_BACKUP_DIR") ?? resolve(this.root, "..", "backup"),
      "prescriptions",
    );
  }
  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    const copy = async () => {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      await mkdir(this.backup, { recursive: true, mode: 0o700 });
      await cp(this.root, this.backup, {
        recursive: true,
        force: false,
        filter: (path) => !path.endsWith(".part"),
      });
    };
    const run = () =>
      void copy().catch(() => Logger.error("Prescription backup failed", "Prescriptions"));
    run();
    this.timer = setInterval(run, 86400000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async clean(file?: Upload) {
    if (
      !file ||
      !file.buffer.length ||
      file.buffer.length >
        Math.min(maxBytes, Number(this.config.get("UPLOAD_MAX_BYTES") ?? maxBytes))
    )
      throw new BadRequestException("Choose an image up to 5 MB");
    try {
      const image = sharp(file.buffer, { limitInputPixels: 20000000, failOn: "warning" });
      const info = await image.metadata();
      if (
        !["jpeg", "png"].includes(info.format) ||
        file.mimetype !== "image/" + info.format ||
        (info.pages ?? 1) > 1
      )
        throw Error();
      const data = await image
        .rotate()
        .resize({ width: 3000, height: 3000, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#fff" })
        .jpeg({ quality: 90 })
        .toBuffer();
      if (data.length > Math.min(maxBytes, Number(this.config.get("UPLOAD_MAX_BYTES") ?? maxBytes)))
        throw Error();
      return data;
    } catch {
      throw new BadRequestException("Use a valid single JPEG or PNG image up to 5 MB");
    }
  }
  async save(tenant: string, id: string, bytes: Buffer) {
    await this.storage.save({
      prescription: { tenantId: tenant, id },
      buffer: bytes,
      originalName: "prescription.jpg",
      declaredMimeType: "image/jpeg",
    });
  }
  async remove(tenant: string, id: string) {
    await this.storage
      .remove(`prescriptions/${tenant}/${id}.jpg`)
      .catch(() => Logger.warn("Could not remove uncommitted prescription", "Prescriptions"));
  }
  async load(tenant: string, id: string) {
    const bytes = await this.storage.read(`prescriptions/${tenant}/${id}.jpg`).catch(() => {
      throw new NotFoundException("Image unavailable");
    });
    return { image: bytes.toString("base64") };
  }
}
