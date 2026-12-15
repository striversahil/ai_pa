import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

const tempDir = join(process.cwd(), ".tmp", "vitest");
mkdirSync(tempDir, { recursive: true });
process.env.TMPDIR = tempDir;

export default defineConfig({
  test: { environment: "node" },
});
