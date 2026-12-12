import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

/**
 * Applies every `prisma/rls/*.sql` file in filename order.
 *
 * The files contain multiple statements and dollar-quoted blocks, so they are
 * handed to `prisma db execute` (which uses the simple query protocol) instead
 * of `$executeRawUnsafe` (which only accepts one prepared statement). No raw
 * SQL string ever goes through the Prisma Client, so the ESLint ban stays
 * meaningful.
 */
async function main() {
  const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("Set MIGRATION_DATABASE_URL (or DATABASE_URL) before running db:rls");
  }

  const directory = join(process.cwd(), "prisma", "rls");
  const schema = join(process.cwd(), "prisma", "schema.prisma");
  const files = (await readdir(directory)).filter((file) => file.endsWith(".sql")).sort();

  if (files.length === 0) {
    console.log("No RLS files found.");
    return;
  }

  for (const file of files) {
    const result = spawnSync(
      "pnpm",
      ["exec", "prisma", "db", "execute", "--file", join(directory, file), "--schema", schema],
      {
        stdio: "inherit",
        // DDL runs as the owner, never as the runtime role (D10).
        env: { ...process.env, DATABASE_URL: url },
        shell: process.platform === "win32",
      },
    );

    if (result.status !== 0) {
      throw new Error(`Failed to apply ${file} (exit ${result.status ?? "unknown"})`);
    }

    console.log(`applied ${file}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
