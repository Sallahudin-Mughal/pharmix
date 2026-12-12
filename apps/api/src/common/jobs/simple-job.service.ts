import { Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { randomUUID } from "node:crypto";

import { JobRejectedError, JobService, type EnqueueOptions, type JobHandler } from "./job.service";
import { JsonLogger } from "../logger/json.logger";
import { TenantContext } from "../tenant/tenant-context";

type JobStatus = "queued" | "running" | "done" | "failed";

interface JobRecord {
  id: string;
  name: string;
  payload: unknown;
  tenantId: string;
  runAt: Date;
  attempt: number;
  maxAttempts: number;
  status: JobStatus;
  enqueuedAt: Date;
  lastError?: string;
}

const TICK_MS = 1_000;
const BASE_BACKOFF_MS = 30_000;

@Injectable()
export class SimpleJobService extends JobService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new JsonLogger("jobs");
  private readonly handlers = new Map<string, JobHandler<unknown>>();
  private readonly jobs = new Map<string, JobRecord>();
  private timer?: NodeJS.Timeout;
  private ticking = false;

  constructor(private readonly tenantContext: TenantContext) {
    super();
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  register<T>(name: string, handler: JobHandler<T>): void {
    if (this.handlers.has(name)) {
      throw new JobRejectedError(`Job "${name}" already has a handler`);
    }
    this.handlers.set(name, handler as JobHandler<unknown>);
  }

  async enqueue<T>(name: string, payload: T, options: EnqueueOptions): Promise<string> {
    if (!options.tenantId) {
      throw new JobRejectedError(`Job "${name}" requires a tenantId (D10)`);
    }
    if (!this.handlers.has(name)) {
      throw new JobRejectedError(`No handler registered for job "${name}"`);
    }

    const id = randomUUID();
    this.jobs.set(id, {
      id,
      name,
      payload,
      tenantId: options.tenantId,
      runAt: options.runAt ?? new Date(),
      attempt: 0,
      maxAttempts: Math.max(1, options.maxAttempts ?? 3),
      status: "queued",
      enqueuedAt: new Date(),
    });

    return id;
  }

  async cancel(jobId: string): Promise<boolean> {
    const job = this.jobs.get(jobId);
    if (!job || job.status === "running" || job.status === "done") return false;
    this.jobs.delete(jobId);
    return true;
  }

  stats() {
    let queued = 0;
    let running = 0;
    for (const job of this.jobs.values()) {
      if (job.status === "queued") queued += 1;
      if (job.status === "running") running += 1;
    }
    return { queued, running, registered: this.handlers.size };
  }

  private async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;

    try {
      const now = Date.now();
      const due = [...this.jobs.values()].filter(
        (job) => job.status === "queued" && job.runAt.getTime() <= now,
      );

      await Promise.all(due.slice(0, 10).map((job) => this.run(job)));
    } finally {
      this.ticking = false;
    }
  }

  private async run(job: JobRecord): Promise<void> {
    const handler = this.handlers.get(job.name);
    if (!handler) {
      this.jobs.delete(job.id);
      return;
    }

    job.status = "running";
    job.attempt += 1;

    try {
      // D10: the handler runs with the job's tenant bound, so PrismaService.db
      // is safe to use inside a job exactly like inside a request.
      await this.tenantContext.run(
        { tenantId: job.tenantId, userId: "system", role: UserRole.OWNER },
        () =>
          handler(job.payload, {
            jobId: job.id,
            tenantId: job.tenantId,
            attempt: job.attempt,
            enqueuedAt: job.enqueuedAt,
          }),
      );
      this.jobs.delete(job.id);
    } catch (error) {
      job.lastError = (error as Error).message;

      if (job.attempt >= job.maxAttempts) {
        job.status = "failed";
        this.logger.error("job failed permanently", { job: job.name, jobId: job.id }, error);
        return;
      }

      job.status = "queued";
      job.runAt = new Date(Date.now() + BASE_BACKOFF_MS * 2 ** (job.attempt - 1));
      this.logger.warn("job will retry", {
        job: job.name,
        jobId: job.id,
        attempt: job.attempt,
        error: job.lastError,
      });
    }
  }
}
