import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { PrismaClient } from "@prisma/client";

/**
 * Applies every `prisma/rls/*.sql` file in filename order.
 *
 * DDL cannot be parameterised, so this is the one deliberate use of
 * `$executeRawUnsafe` in the codebase: the input is a local, committed file,
 * never user data.
 */
async function main() {
  const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("Set MIGRATION_DATABASE_URL (or DATABASE_URL) before running db:rls");
  }

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const directory = join(process.cwd(), "prisma", "rls");
  const files = (await readdir(directory)).filter((file) => file.endsWith(".sql")).sort();

  if (files.length === 0) {
    console.log("No RLS files found.");
    return;
  }

  for (const file of files) {
    const sql = await readFile(join(directory, file), "utf8");
    // eslint-disable-next-line no-restricted-syntax -- local committed DDL, not user input
    await prisma.$executeRawUnsafe(sql);
    console.log(`applied ${file}`);
  }

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  process.exitCode = 1;
});
