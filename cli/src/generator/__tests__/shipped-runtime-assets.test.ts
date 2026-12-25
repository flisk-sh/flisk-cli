// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isShippedRuntimeAsset, SHIPPED_RUNTIME_ASSET_HASHES } from "../shipped-runtime-assets.js";

const templates = resolve(
  __dirname,
  "../../../../runtime/shared-platform-engineering/docker-templates",
);
const oldScript = readFileSync(resolve(__dirname, "fixtures/install-deps-1.4.86.sh"));

describe("shipped runtime assets", () => {
  it("lists the current version of every docker-templates script, so the next release still recognises it", () => {
    for (const name of readdirSync(templates)) {
      const text = readFileSync(resolve(templates, name), "utf-8").replace(/\r\n/g, "\n");
      const hash = createHash("sha256").update(text).digest("hex");
      expect(
        SHIPPED_RUNTIME_ASSET_HASHES[name] ?? [],
        `append ${hash} to "${name}" in cli/src/generator/shipped-runtime-assets.ts and keep the older hashes`,
      ).toContain(hash);
    }
  });

  it("recognises the install-deps.sh of 1.4.86, with LF or CRLF line endings", () => {
    expect(isShippedRuntimeAsset("install-deps.sh", oldScript)).toBe(true);
    const crlf = Buffer.from(oldScript.toString("utf-8").replace(/\n/g, "\r\n"));
    expect(isShippedRuntimeAsset("install-deps.sh", crlf)).toBe(true);
  });

  it("recognises the copy the starters came with: the one of 1.4.0 with --ignore-scripts", () => {
    const starter = readFileSync(resolve(__dirname, "fixtures/install-deps-starters.sh"), "utf-8");
    expect(isShippedRuntimeAsset("install-deps.sh", Buffer.from(starter))).toBe(true);
    const edited = starter.replace("--ignore-scripts", "--ignore-scripts --production");
    expect(edited).not.toBe(starter);
    expect(isShippedRuntimeAsset("install-deps.sh", Buffer.from(edited))).toBe(false);
  });

  it("leaves the current script with --ignore-scripts added alone, a guard some projects keep on purpose", () => {
    const current = readFileSync(resolve(templates, "install-deps.sh"), "utf-8");
    const guarded = current
      .replace("bun install $args", "bun install --ignore-scripts $args")
      .replace(/ # NOSONAR S6505.*/, "");
    expect(guarded).toContain("bun install --ignore-scripts $args");
    expect(isShippedRuntimeAsset("install-deps.sh", Buffer.from(guarded))).toBe(false);
  });

  it("does not recognise an edited copy, another script's content or an unknown file", () => {
    const edited = Buffer.concat([oldScript, Buffer.from("echo ours\n")]);
    expect(isShippedRuntimeAsset("install-deps.sh", edited)).toBe(false);
    expect(isShippedRuntimeAsset("prisma-normalize-client.sh", oldScript)).toBe(false);
    expect(isShippedRuntimeAsset("constructor", oldScript)).toBe(false);
  });
});
