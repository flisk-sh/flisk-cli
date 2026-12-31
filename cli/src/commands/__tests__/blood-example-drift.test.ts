// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bloodBackendProvider } from "../../backend-languages/blood.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const exampleDir = join(
  repoRoot,
  "examples",
  "one-backend-blood",
  "services",
  "one-backend-blood",
  "api",
);

// The example is what `flisk resource api-backend --type backend --language blood
// --stack one-backend-blood` generates. If the Blood provider changes, regenerate the example.
describe("examples/one-backend-blood", () => {
  const generated = bloodBackendProvider.createFiles?.("api-backend") ?? [];

  it("generates files to compare against", () => {
    expect(generated.map((file) => file.filename).sort()).toEqual(["main.blood", "package.blood"]);
  });

  for (const file of generated) {
    it(`${file.filename} matches the Blood provider output`, () => {
      expect(readFileSync(join(exampleDir, file.filename), "utf-8")).toBe(file.content);
    });
  }

  it("declares the blood provider and the routed health path", () => {
    const service = JSON.parse(readFileSync(join(exampleDir, "service.json"), "utf-8"));
    expect(service).toMatchObject({
      appName: "api-backend",
      appType: "backend",
      stack: "one-backend-blood",
      language: "blood",
      healthCheckPath: "/health",
    });
  });
});
