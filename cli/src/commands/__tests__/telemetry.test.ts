// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let home: string;

async function runTelemetry(...args: string[]): Promise<string> {
  // Commander keeps option values between parses of one command object, so each run gets its own.
  vi.resetModules();
  const { telemetryCommand } = await import("../telemetry.js");
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    const program = new Command().exitOverride().addCommand(telemetryCommand);
    await program.parseAsync(["telemetry", ...args], { from: "user" });
    return log.mock.calls.flat().join("\n");
  } finally {
    log.mockRestore();
  }
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "flisk-telemetry-home-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  for (const name of ["CI", "DO_NOT_TRACK", "FLISK_OFFLINE", "FLISK_TELEMETRY"]) {
    vi.stubEnv(name, undefined);
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

describe("flisk telemetry", () => {
  it("is off until someone turns it on", async () => {
    expect(await runTelemetry()).toBe("Telemetry is off.");
    expect(await runTelemetry("on")).toContain("Telemetry is on.");
    expect(await runTelemetry()).toContain("Telemetry is on.");
    expect(await runTelemetry("off")).toBe("Telemetry is off.");
  });

  it("names the variable that keeps it off", async () => {
    vi.stubEnv("DO_NOT_TRACK", "1");
    const output = await runTelemetry("on");
    expect(output).toContain("Telemetry is off.");
    expect(output).toContain("DO_NOT_TRACK keeps it off here");
  });

  it("prints one envelope with --json", async () => {
    await runTelemetry("on");
    expect(JSON.parse(await runTelemetry("--json"))).toEqual({
      schemaVersion: 1,
      errors: [],
      data: {
        isOn: true,
        answer: "yes",
        blockedBy: null,
        week: null,
        projects: [],
        file: join(home, ".config", "flisk", "telemetry.json"),
        url: "https://analytics.flisk.si/cli",
      },
    });
  });
});
