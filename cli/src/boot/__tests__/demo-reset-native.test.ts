// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isProcessAlive, nativeRunStatePath } from "../../utils/native-runtime.js";
import { type DemoBootstrapInput, runDemoBootstrap } from "../demo.js";

describe("runDemoBootstrap --reset with real stopNativeRun (#1423)", () => {
  let home: string;
  let demoDir: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "demo-reset-real-home-"));
    demoDir = mkdtempSync(join(tmpdir(), "demo-reset-real-dir-"));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(home, { recursive: true, force: true });
    rmSync(demoDir, { recursive: true, force: true });
  });

  const resetInput = (): DemoBootstrapInput => ({
    argv: ["node", "flisk", "demo", "--reset", "--dir", demoDir, "--yes"],
    rootOptions: {
      keep: false,
      reset: true,
      help: false,
      yes: true,
      template: "demo",
      dir: demoDir,
    },
    version: "0.0.0-test",
    home: () => home,
    cwd: () => demoDir,
  });

  it("keeps run.json and the folder across a retry when a live process cannot be verified", async () => {
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
      stdio: "ignore",
    });
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    try {
      const pid = child.pid as number;
      expect(isProcessAlive(pid)).toBe(true);
      mkdirSync(join(demoDir, ".flisk", "native"), { recursive: true });
      writeFileSync(join(demoDir, ".flisk", "demo-native.json"), "{}\n");
      // No startTime recorded: stopNativeRun must leave this live pid untouched and keep run.json.
      writeFileSync(
        nativeRunStatePath(demoDir),
        JSON.stringify({
          pid: 999_999,
          startedAt: new Date().toISOString(),
          services: { api: { pid } },
        }),
      );

      expect(await runDemoBootstrap(resetInput())).toBe(1);
      expect(existsSync(demoDir)).toBe(true);
      expect(existsSync(nativeRunStatePath(demoDir))).toBe(true);
      expect(isProcessAlive(pid)).toBe(true);

      // Retrying reset must still refuse instead of treating the run as stopped.
      expect(await runDemoBootstrap(resetInput())).toBe(1);
      expect(existsSync(demoDir)).toBe(true);
      expect(existsSync(nativeRunStatePath(demoDir))).toBe(true);
      expect(isProcessAlive(pid)).toBe(true);

      child.kill("SIGKILL");
      await exited;

      expect(await runDemoBootstrap(resetInput())).toBe(0);
      expect(existsSync(demoDir)).toBe(false);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        await exited;
      }
    }
  });
});
