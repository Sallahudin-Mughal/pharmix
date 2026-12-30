import { z } from "zod";

/**
 * Fail fast on bad configuration. Anything missing here produces a readable
 * error at boot instead of a confusing crash on the first request.
 *
 * `validate` receives the merged object (process.env + .env files).
 */
const envSchema = z.object({
  PLATFORM_DATABASE_URL: z.string().url().optional(),
  PLATFORM_EMAIL: z.string().email().optional(),
  PLATFORM_PASSWORD_HASH: z.string().min(1).optional(),
  TENANT_PLANS: z
    .string()
    .default("{}")
    .transform((value, ctx) => {
      try {
        return z
          .record(
            z.string().uuid(),
            z.enum(["RETAIL_BASIC", "RETAIL_PRO", "WHOLESALE", "ENTERPRISE"]),
          )
          .parse(JSON.parse(value));
      } catch {
        ctx.addIssue({
          code: "custom",
          message: "Expected a JSON map of tenant UUIDs to plan codes",
        });
        return z.NEVER;
      }
    }),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  MIGRATION_DATABASE_URL: z.string().min(1).optional(),
  PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(30),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().default(30),
  INVITE_TTL_DAYS: z.coerce.number().int().positive().default(7),
  UPLOAD_BACKUP_DIR: z.string().optional(),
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

  if (env.NODE_ENV === "production" && env.DATABASE_URL === env.MIGRATION_DATABASE_URL) {
    throw new Error(
      "DATABASE_URL and MIGRATION_DATABASE_URL must differ in production (D10: pharma_app vs pharma_owner).",
    );
  }

  return env;
}
