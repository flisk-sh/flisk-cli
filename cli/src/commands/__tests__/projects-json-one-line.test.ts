// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { createTempProject, runFlisk } from "../../test-support/index.js";

const masterConfigFiles = ["TILT_TECH_STACK.star", "TILT_RESOURCE_DEFAULTS.star", "spec.master"];

function configureProject(generated: boolean | string[]): string {
  return createTempProject({
    resources: {
      api: { runtime: "node", stack: "backend" },
      worker: { runtime: "node" },
    },
    generated: generated === true ? masterConfigFiles : generated === false ? [] : generated,
  });
}

function runProjects(args: readonly string[], cwd: string) {
  return runFlisk(["projects", ...args], { cwd, env: { NO_COLOR: undefined, FORCE_COLOR: "1" } });
}

/** A compact `--json` envelope is a single newline-terminated line of JSON. */
function assertOneJsonLine(result: ReturnType<typeof runFlisk>): void {
  // Diagnostics are allowed on stderr (see machine-readable-cli.md); stdout carries exactly one envelope.
  const lines = result.stdout.split("\n").filter((line) => line !== "");
  expect(lines).toHaveLength(1);
  expect(() => JSON.parse(lines[0]!)).not.toThrow();
}

/** `projects --json` is fully quiet on stderr: it has no diagnostic to report. */
function assertSilentStderr(result: ReturnType<typeof runFlisk>): void {
  expect(result.stderr).toBe("");
}

describe("flisk projects --json emits one compact line (#145)", () => {
  it("prints one line for the project report", () => {
    const projectRoot = configureProject(true);
    const result = runProjects(["--json"], projectRoot);
    assertSilentStderr(result);
    assertOneJsonLine(result);
  });

  it("prints one line when --check fails on missing master files", () => {
    const projectRoot = configureProject(false);
    const result = runProjects(["--json", "--check"], projectRoot);
    expect(result.status).toBe(1);
    assertSilentStderr(result);
    assertOneJsonLine(result);
  });

  it("prints one line for --stale", () => {
    const projectRoot = configureProject(false);
    const result = runProjects(["--stale", "--json"], projectRoot);
    assertSilentStderr(result);
    assertOneJsonLine(result);
  });

  it("keeps the envelope fields other consumers already rely on", () => {
    const projectRoot = configureProject(true);
    const result = runProjects(["--json"], projectRoot);
    expect(JSON.parse(result.stdout.split("\n").find((line) => line !== "")!)).toEqual({
      schemaVersion: 1,
      data: {
        projectRoot,
        configured: true,
        missingFiles: [],
        resources: 2,
        stacks: ["backend"],
        unassignedResources: 1,
      },
      errors: [],
    });
  });

  it("prints one line for every read-only JSON command, not only projects", () => {
    const projectRoot = configureProject(false);
    const commands: readonly (readonly string[])[] = [
      ["stacks", "--json"],
      ["resources", "--json"],
      ["status", "--json"],
      ["version", "--json"],
      ["tool", "list", "--json"],
      ["logs", "--json"],
      ["config", "verify", "--json"],
      ["config", "explain", "--json"],
      ["project", "--list", "--json"],
      ["projects", "--json"],
      ["projects", "--stale", "--json"],
    ];

    for (const command of commands) {
      const result = runFlisk(command, {
        cwd: projectRoot,
        env: { NO_COLOR: undefined, FORCE_COLOR: "1" },
      });
      assertOneJsonLine(result);
    }
  }, 60_000);
});
