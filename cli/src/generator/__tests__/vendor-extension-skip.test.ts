// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// #876: `config regenerate` (and every regenerating `flisk up`) must not recopy the vendored
// engine when the source fingerprint already matches.
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTempDir, createTempProject, validProjectJson } from "../../test-support/index.js";
import { generateMasterConfigs } from "../template-engine.js";

const cpSyncCalls: string[][] = [];
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    cpSync: ((source: string, dest: string, options?: Parameters<typeof actual.cpSync>[2]) => {
      cpSyncCalls.push([source, dest]);
      return actual.cpSync(source, dest, options);
    }) as typeof actual.cpSync,
  };
});

function makeExtensionSource(): string {
  const root = createTempDir("flisk-ext-src-");
  fs.writeFileSync(path.join(root, "Tiltfile"), "# extension Tiltfile\n");
  for (const dir of ["engine", "discovery", "specs", "ext"]) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    fs.writeFileSync(path.join(root, dir, "main.star"), `# ${dir}\n`);
  }
  return root;
}

function vendorCpSyncCount(source: string): number {
  return cpSyncCalls.filter(([src]) => src.startsWith(source + path.sep)).length;
}

describe("vendored extension skip when fingerprint matches (#876)", () => {
  beforeEach(() => {
    cpSyncCalls.length = 0;
    vi.unstubAllEnvs();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("skips cpSync when the fingerprint already matches", async () => {
    const source = makeExtensionSource();
    vi.stubEnv("FLISK_EXTENSION_SOURCE", source);
    const projectRoot = createTempProject({
      projectJson: validProjectJson({
        name: "skip-vendored",
        discoveryPaths: ["services/*/*"],
      }),
    });

    // First regenerate vendors the extension: cpSync is used for each extension dir.
    await generateMasterConfigs(projectRoot, { quiet: true });
    const first = vendorCpSyncCount(source);
    expect(first).toBeGreaterThan(0);

    // Second regenerate on unchanged sources: fingerprint matches, so no vendor cpSync.
    cpSyncCalls.length = 0;
    await generateMasterConfigs(projectRoot, { quiet: true });
    expect(vendorCpSyncCount(source)).toBe(0);

    // Editing a source file invalidates the fingerprint and re-vendors.
    fs.writeFileSync(path.join(source, "engine", "main.star"), "# engine, next release\n");
    cpSyncCalls.length = 0;
    await generateMasterConfigs(projectRoot, { quiet: true });
    expect(vendorCpSyncCount(source)).toBeGreaterThan(0);
  });
});
