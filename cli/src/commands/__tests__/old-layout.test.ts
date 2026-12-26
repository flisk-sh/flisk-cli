// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { toolProjectRoot } from "../../mcp/tools/in-process.js";
import { createTempDir, runFlisk } from "../../test-support/index.js";
import { oldLayoutError } from "../../utils/errors.js";
import { resolveOsProject } from "../os/surface.js";

/** A project from before the rename: `.tdk/project.json`, no `.flisk`. */
function oldProject(): string {
  const root = createTempDir("old-layout");
  mkdirSync(join(root, ".tdk"));
  writeFileSync(
    join(root, ".tdk", "project.json"),
    '{"version":"1.0","project":{"name":"old","version":"1.0.0"}}',
  );
  return root;
}

const message = (root: string): string =>
  `${join(root, ".tdk")} is the old name of the .flisk folder, and Flisk no longer reads it`;

describe("a project in the old .tdk layout", () => {
  it.each([[["status"]], [["logs"]], [["resources"]], [["config", "verify"]], [["up"]]])(
    "flisk %j names the old folder and says how to move it",
    (args) => {
      const root = oldProject();
      const result = runFlisk(args, { cwd: root, timeout: 60_000 });
      const output = result.stdout + result.stderr;
      expect(result.status, output).toBe(1);
      expect(output).toContain(message(root));
      expect(output).toContain(`Rename it to ${join(root, ".flisk")}`);
      expect(output).toContain("flisk config regenerate");
      // It would create a second, empty project next to the old one.
      expect(output).not.toContain("flisk project --yes");
    },
  );

  it("flisk status --json keeps the code NOT_IN_PROJECT", () => {
    const root = oldProject();
    const result = runFlisk(["status", "--json"], { cwd: root, timeout: 60_000 });
    expect(JSON.parse(result.stdout).errors[0]).toMatchObject({
      code: "NOT_IN_PROJECT",
      message: message(root),
    });
  });

  it("finds it from a subfolder, through --project, flisk os and the MCP tools", () => {
    const root = oldProject();
    const sub = join(root, "services");
    mkdirSync(sub);
    const outside = createTempDir("old-layout-outside");
    const named = runFlisk(["status", "--project", sub], { cwd: outside, timeout: 60_000 });
    expect(named.stderr).toContain(message(root));
    expect(() => resolveOsProject(sub, outside)).toThrow(message(root));
    expect(() => toolProjectRoot(sub)).toThrow(message(root));
  });

  it("following the hint makes it a project again", () => {
    const root = oldProject();
    renameSync(join(root, ".tdk"), join(root, ".flisk"));
    expect(oldLayoutError(root)).toBeNull();
    const regenerate = runFlisk(["config", "regenerate"], { cwd: root, timeout: 60_000 });
    expect(regenerate.status, regenerate.stdout + regenerate.stderr).toBe(0);
    const verify = runFlisk(["config", "verify"], { cwd: root, timeout: 60_000 });
    expect(verify.status, verify.stdout + verify.stderr).toBe(0);
  });
});
