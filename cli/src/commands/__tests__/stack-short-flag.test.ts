// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import type { Command } from "commander";
import { describe, expect, it } from "vitest";
import { createProgram } from "../../program.js";
import { createTempProject, parseEnvelope, runFlisk } from "../../test-support/index.js";

/** A project with two stacks, so a stack filter has something to leave out. */
function project(): string {
  return createTempProject({
    stacks: {
      app: { gateway: { appType: "backend", port: 3100, command: "node app.js" } },
      web: { frontend: { appType: "frontend", port: 3000, command: "node web.js" } },
    },
  });
}

/** Every command in the real program that declares a `--stack` option. */
function stackOptions(): Array<{ path: string; flags: string }> {
  const rows: Array<{ path: string; flags: string }> = [];
  const walk = (command: Command, path: string[]): void => {
    for (const option of command.options) {
      if (option.long === "--stack") {
        rows.push({ path: path.join(" "), flags: option.flags });
      }
    }
    for (const subcommand of command.commands) {
      walk(subcommand, [...path, subcommand.name()]);
    }
  };
  walk(createProgram(), []);
  return rows;
}

const STACK_OPTIONS = stackOptions();

describe("stack short option", () => {
  it("finds every command that takes --stack", () => {
    expect(STACK_OPTIONS.map((row) => row.path)).toEqual([
      "stacks",
      "resources",
      "status",
      "resource",
      "tool add",
      "networks",
      "agent list",
    ]);
  });

  it.each(STACK_OPTIONS)("$path takes -s, --stack <stack>", ({ flags }) => {
    expect(flags).toBe("-s, --stack <stack>");
  });

  it("stacks -s filters to one stack", () => {
    const result = runFlisk(["stacks", "-s", "app", "--json"], { cwd: project() });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(parseEnvelope(result.stdout).data.stacks).toEqual([{ name: "app", resourceCount: 1 }]);
  });

  it("status -s filters to one stack", () => {
    const result = runFlisk(["status", "-s", "app", "--json"], { cwd: project() });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const report = parseEnvelope(result.stdout).data;
    expect(report.stacks.map((entry: { name: string }) => entry.name)).toEqual(["app"]);
    expect(JSON.stringify(report.resources)).not.toContain('"name":"web"');
  });

  it("status reports an unknown short option without the positional hint", () => {
    const result = runFlisk(["status", "-x", "app"], { cwd: project() });
    expect(result.status).toBe(2);
    const combined = `${result.stdout}\n${result.stderr}`;
    expect(combined).toContain("Unknown option '-x'");
    expect(combined).not.toContain("Service names are not positional");
  });
});
