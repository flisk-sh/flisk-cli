// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const engine = readFileSync(
  join(repoRoot, "runtime/engine/topologies/platform/docker/dockerfile/language_dockerfile.star"),
  "utf-8",
);
const template = engine.slice(
  engine.indexOf('_BLOOD = """'),
  engine.indexOf("def _blood_template_args"),
);

describe("the Blood Dockerfile", () => {
  it("downloads a pinned release and checks its sha256 on both platforms", () => {
    expect(engine).toMatch(/BLOOD_VERSION = "\d+\.\d+\.\d+"/);
    expect(engine).toMatch(/"linux-x86_64": "[0-9a-f]{64}"/);
    expect(engine).toMatch(/"linux-arm64": "[0-9a-f]{64}"/);
    expect(template).toContain("sha256sum -c -");
  });

  it("has a test stage and a production stage that does not depend on the build machine's processor", () => {
    expect(template).toContain("AS test");
    expect(template).toContain("blood test");
    expect(template).toContain("AS production");
    expect(template).toContain("BLOOD_CPU=generic");
  });
});
