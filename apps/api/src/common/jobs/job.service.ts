export interface JobContext {
  jobId: string;
  /** D10: every job runs inside a tenant context. */
  tenantId: string;
  attempt: number;
  enqueuedAt: Date;
}

export type JobHandler<T> = (payload: T, context: JobContext) => Promise<void>;

export interface EnqueueOptions {
  tenantId: string;
  /** When it should run. Default: immediately. */
  runAt?: Date;
  /** Total attempts, including the first one. Default 3. */
  maxAttempts?: number;
}

export class JobRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobRejectedError";
  }
}

/**
 * Background work goes through this interface, never through a bare
 * `setTimeout` in a controller.
 *
 * Phase 1 ships an in-memory implementation. When reports/offline sync grow,
 * swap in pg-boss (Postgres, no Redis) behind the same interface — callers do
 * not change. Until then a process restart drops queued jobs, which is
 * acceptable because nothing in Phase 1 is retried-critical.
 */
export abstract class JobService {
  abstract register<T>(name: string, handler: JobHandler<T>): void;
  abstract enqueue<T>(name: string, payload: T, options: EnqueueOptions): Promise<string>;
  abstract cancel(jobId: string): Promise<boolean>;
  abstract stats(): { queued: number; running: number; registered: number };
}
