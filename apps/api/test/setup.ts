import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { config } from "dotenv";

/**
 * Loads the repo-root `.env` for local integration runs. CI passes the same
 * variables through the workflow environment, and `override: false` keeps those
 * values authoritative.
 */
const rootEnv = resolve(__dirname, "../../../.env");
if (existsSync(rootEnv)) {
  config({ path: rootEnv, override: false, quiet: true });
}
