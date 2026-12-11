import { spawnSync } from "node:child_process";

/**
 * Runs Prisma migrations as the owner role (D10).
 *
 * Prisma only reads DATABASE_URL, so this wrapper swaps in
 * MIGRATION_DATABASE_URL for the child process. Usage:
 *
 *   tsx prisma/migrate.ts migrate dev --name add_x
 *   tsx prisma/migrate.ts migrate deploy
 *   tsx prisma/migrate.ts migrate status
 */
const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;

if (!url) {
  console.error("Set MIGRATION_DATABASE_URL (or DATABASE_URL) before running migrations.");
  process.exit(1);
}

if (url === process.env.DATABASE_URL && process.env.NODE_ENV === "production") {
  console.error("Refusing to migrate with the runtime DATABASE_URL in production (D10).");
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("Usage: tsx prisma/migrate.ts migrate <dev|deploy|status|resolve>");
  process.exit(1);
}

const result = spawnSync("pnpm", ["exec", "prisma", ...args], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url },
  shell: process.platform === "win32",
});

process.exit(result.status ?? 1);
