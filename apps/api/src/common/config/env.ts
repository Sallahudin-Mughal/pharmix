import { z } from "zod";

/**
 * Fail fast on bad configuration. Anything missing here produces a readable
 * error at boot instead of a confusing crash on the first request.
 *
 * `validate` receives the merged object (process.env + .env files).
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  MIGRATION_DATABASE_URL: z.string().min(1).optional(),
  PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  JWT_SECRET: z.string().optional(),
  UPLOAD_DIR: z.string().default("./uploads"),
  UPLOAD_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(5 * 1024 * 1024),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}\n\nCopy .env.example to .env.`);
  }

  const env = parsed.data;

  // Auth lands in Phase 2, but a production deploy without a secret is never
  // acceptable — the API must not start.
  if (env.NODE_ENV === "production" && (env.JWT_SECRET?.length ?? 0) < 32) {
    throw new Error("JWT_SECRET must be at least 32 characters in production.");
  }

  if (env.NODE_ENV === "production" && env.DATABASE_URL === env.MIGRATION_DATABASE_URL) {
    throw new Error(
      "DATABASE_URL and MIGRATION_DATABASE_URL must differ in production (D10: pharma_app vs pharma_owner).",
    );
  }

  return env;
}
