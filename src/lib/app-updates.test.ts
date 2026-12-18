import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ADDITIVE_UPDATES } from "./app-updates";
import { EXPECTED_MIGRATIONS } from "./migrations";

describe("database updates the owner can apply", () => {
  it("match their migration files exactly", () => {
    for (const [name, body] of Object.entries(ADDITIVE_UPDATES)) {
      expect(EXPECTED_MIGRATIONS).toContain(name);
      expect(body).toBe(readFileSync(path.join(process.cwd(), "migrations", name), "utf8"));
    }
  });
  it("never drop a table or column, or delete or update rows", () => {
    for (const body of Object.values(ADDITIVE_UPDATES)) {
      expect(body).not.toMatch(/drop\s+(table|column)|delete\s+from|update\s+\w+\s+set|truncate/i);
    }
  });
});
