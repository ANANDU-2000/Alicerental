import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EXPECTED_MIGRATIONS } from "./migrations";

describe("migration list", () => {
  it("matches the files in /migrations", () => {
    const files = readdirSync(path.join(__dirname, "..", "..", "migrations")).filter((f) => f.endsWith(".sql")).sort();
    expect(EXPECTED_MIGRATIONS).toEqual(files);
  });
});
