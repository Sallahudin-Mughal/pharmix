import { afterEach, describe, expect, it, vi } from "vitest";

import { validateEnv } from "../config/env";
import { JsonLogger } from "./json.logger";

afterEach(() => vi.restoreAllMocks());

describe("JsonLogger", () => {
  it("shows which startup variables failed validation", () => {
    const output = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const logger = new JsonLogger("startup");
    try {
      validateEnv({});
    } catch (error) {
      logger.error(error);
    }

    const entry = JSON.parse(String(output.mock.calls[0]?.[0]));
    expect(entry.message).toMatchObject({
      name: "Error",
      message: expect.stringMatching(/DATABASE_URL[\s\S]*JWT_SECRET/),
    });
  });

  it("redacts database connection strings in messages and details", () => {
    const output = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const url = "postgresql://role:example-password@database.example/neondb";
    new JsonLogger().error(new Error("Connection failed to " + url), { DATABASE_URL: url });

    const line = String(output.mock.calls[0]?.[0]);
    expect(line).not.toContain(url);
    expect(JSON.parse(line)).toMatchObject({
      message: { name: "Error", message: "Connection failed to [redacted database URL]" },
      detail: { DATABASE_URL: "[redacted]" },
    });
  });
});
