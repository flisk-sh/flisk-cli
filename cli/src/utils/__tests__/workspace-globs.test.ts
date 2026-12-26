// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isOutsideWorkspaces } from "../workspace-globs.js";

describe("isOutsideWorkspaces", () => {
  let root: string;
  const rootPackage = (content: unknown) =>
    writeFileSync(join(root, "package.json"), JSON.stringify(content));

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "workspace-globs-"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it.each([
    [["services/*/*", "web"], true],
    [["packages/*"], false],
    [["./packages/shared/"], false],
    [["packages/sha*"], false],
    [["packages/**"], false],
    [["**"], false],
    [["packages"], true],
    [["packages/*/*"], true],
  ])("workspaces %j leave packages/shared out: %s", (workspaces, isOutside) => {
    rootPackage({ workspaces });
    expect(isOutsideWorkspaces(root, "packages/shared")).toBe(isOutside);
  });

  it("reads the object form, and a package.json without workspaces", () => {
    rootPackage({ workspaces: { packages: ["packages/*"] } });
    expect(isOutsideWorkspaces(root, "packages/shared")).toBe(false);
    rootPackage({});
    expect(isOutsideWorkspaces(root, "packages/shared")).toBe(true);
  });

  it("says nothing without a package.json, or when pnpm has its own workspace file", () => {
    expect(isOutsideWorkspaces(root, "packages/shared")).toBe(false);
    rootPackage({});
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: []\n");
    expect(isOutsideWorkspaces(root, "packages/shared")).toBe(false);
  });
});
